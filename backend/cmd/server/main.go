package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/halwaii/chromastone/backend/internal/api"
	"github.com/halwaii/chromastone/backend/internal/auth"
	"github.com/halwaii/chromastone/backend/internal/runner"
	"github.com/halwaii/chromastone/backend/internal/webhook"
)

const defaultAddr = ":8080"

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))

	if err := run(); err != nil {
		slog.Error("server failed", "error", err)
		os.Exit(1)
	}
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if len(os.Args) == 2 && os.Args[1] == "migrate-auth" {
		return auth.Migrate(ctx, os.Getenv("CHROMASTONE_AUTH_DATABASE_URL"))
	}
	if len(os.Args) != 1 {
		return errors.New("supported command: migrate-auth")
	}
	addr, err := listenAddress()
	if err != nil {
		return err
	}

	rateLimitConfig, err := endpointCreationRateLimitConfigFromEnv()
	if err != nil {
		return err
	}
	limiter, err := api.NewCreationRateLimiter(rateLimitConfig)
	if err != nil {
		return fmt.Errorf("configure endpoint creation rate limit: %w", err)
	}
	historyMaxBytes, err := historyMaxBytesFromEnv()
	if err != nil {
		return err
	}
	registry := webhook.NewRegistry(webhook.DefaultRegistryCapacity)
	events := webhook.NewBroadcaster()
	defer events.Close()
	history := webhook.NewHistoryStoreWithEvents(registry, historyMaxBytes, events)
	proxies, err := api.TrustedProxyCIDRs(os.Getenv("CHROMASTONE_TRUSTED_PROXY_CIDRS"))
	if err != nil {
		return err
	}
	handler := api.WithIngressLimits(api.NewHandlerWithEvents(registry, limiter, history, events), proxies)
	runnerService, err := runner.NewFromEnv(os.Getenv)
	if err != nil {
		return err
	}
	authService, err := auth.New(ctx, os.Getenv)
	if err != nil {
		return err
	}
	defer authService.Close()
	if err := runnerService.ConfigureHosted(ctx, authService.Enabled(), os.Getenv); err != nil {
		return err
	}
	defer runnerService.Close()
	handler = api.WithRunner(handler, runnerService, proxies, authService)
	handler = authService.Wrap(handler)
	if authService.Enabled() {
		handler = api.WithOAuthLoginLimits(handler, proxies)
	}
	if dir := os.Getenv("CHROMASTONE_STATIC_DIR"); dir != "" {
		handler, err = api.WithFrontend(handler, os.DirFS(dir))
		if err != nil {
			return err
		}
	}

	server := &http.Server{
		Addr:              addr,
		Handler:           api.WithSecurityHeadersForAuth(handler, authService.Enabled()),
		MaxHeaderBytes:    32 << 10,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go history.RunCleanup(ctx)
	runnerCleanupDone := make(chan struct{})
	go func() {
		defer close(runnerCleanupDone)
		runnerService.RunCleanup(ctx)
	}()
	cleanupDone := make(chan struct{})
	go func() {
		defer close(cleanupDone)
		authService.RunCleanup(ctx)
	}()
	defer func() {
		stop()
		<-cleanupDone
		<-runnerCleanupDone
	}()

	serverErrors := make(chan error, 1)
	go func() {
		slog.Info("starting HTTP server", "addr", addr)
		serverErrors <- server.ListenAndServe()
	}()

	select {
	case err := <-serverErrors:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return fmt.Errorf("serve HTTP: %w", err)
	case <-ctx.Done():
		slog.Info("shutdown signal received")
		events.Close()

		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()

		if err := server.Shutdown(shutdownCtx); err != nil {
			_ = server.Close()
			return fmt.Errorf("shut down HTTP server: %w", err)
		}
		if err := <-serverErrors; err != nil && !errors.Is(err, http.ErrServerClosed) {
			return fmt.Errorf("serve HTTP during shutdown: %w", err)
		}

		slog.Info("HTTP server stopped")
		return nil
	}
}

func listenAddress() (string, error) {
	if addr := os.Getenv("CHROMASTONE_ADDR"); addr != "" {
		return addr, nil
	}
	if port := os.Getenv("PORT"); port != "" {
		number, err := strconv.ParseUint(port, 10, 16)
		if err != nil || number == 0 {
			return "", errors.New("PORT must be an integer from 1 to 65535")
		}
		return ":" + strconv.FormatUint(number, 10), nil
	}
	return defaultAddr, nil
}
func historyMaxBytesFromEnv() (int64, error) {
	raw := os.Getenv("CHROMASTONE_HISTORY_MAX_BYTES")
	if raw == "" {
		return webhook.DefaultHistoryMaxBytes, nil
	}
	maxBytes, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || maxBytes <= 0 {
		return 0, errors.New("CHROMASTONE_HISTORY_MAX_BYTES must be a positive integer")
	}
	return maxBytes, nil
}

func endpointCreationRateLimitConfigFromEnv() (api.CreationRateLimitConfig, error) {
	rateLimitConfig := api.DefaultCreationRateLimitConfig()
	if rawLimit := os.Getenv("CHROMASTONE_ENDPOINT_CREATE_LIMIT"); rawLimit != "" {
		limit, err := strconv.Atoi(rawLimit)
		if err != nil {
			return api.CreationRateLimitConfig{}, fmt.Errorf("parse CHROMASTONE_ENDPOINT_CREATE_LIMIT: %w", err)
		}
		rateLimitConfig.Requests = limit
	}
	if rawWindow := os.Getenv("CHROMASTONE_ENDPOINT_CREATE_WINDOW"); rawWindow != "" {
		window, err := time.ParseDuration(rawWindow)
		if err != nil {
			return api.CreationRateLimitConfig{}, fmt.Errorf("parse CHROMASTONE_ENDPOINT_CREATE_WINDOW: %w", err)
		}
		rateLimitConfig.Window = window
	}
	if _, err := api.NewCreationRateLimiter(rateLimitConfig); err != nil {
		return api.CreationRateLimitConfig{}, fmt.Errorf("validate endpoint creation rate limit: %w", err)
	}
	return rateLimitConfig, nil
}
