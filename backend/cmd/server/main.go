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
	addr := os.Getenv("CHROMASTONE_ADDR")
	if addr == "" {
		addr = defaultAddr
	}

	rateLimitConfig, err := endpointCreationRateLimitConfigFromEnv()
	if err != nil {
		return err
	}
	handler, err := api.NewHandlerWithConfig(webhook.NewRegistry(webhook.DefaultRegistryCapacity), rateLimitConfig)
	if err != nil {
		return fmt.Errorf("configure endpoint creation rate limit: %w", err)
	}

	server := &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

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
