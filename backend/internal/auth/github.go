package auth

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	githubAuthorize = "https://github.com/login/oauth/authorize"
	githubExchange  = "https://github.com/login/oauth/access_token"
	githubProfile   = "https://api.github.com/user"
)

var errGitHub = errors.New("GitHub authentication failed")

type githubClient struct {
	config
	http *http.Client
}

func newGitHub(c config) githubClient {
	return githubClient{c, &http.Client{
		Timeout: 4 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}}
}

func (g githubClient) authorize(state, challenge string) string {
	return githubAuthorize + "?" + url.Values{
		"client_id":             {g.clientID},
		"redirect_uri":          {g.callback},
		"state":                 {state},
		"scope":                 {""},
		"code_challenge":        {challenge},
		"code_challenge_method": {"S256"},
	}.Encode()
}

func (g githubClient) identity(ctx context.Context, code, verifier string) (user, error) {
	form := url.Values{
		"client_id":     {g.clientID},
		"client_secret": {g.secret},
		"redirect_uri":  {g.callback},
		"code":          {code},
		"code_verifier": {verifier},
	}
	exchange, err := http.NewRequestWithContext(ctx, http.MethodPost, githubExchange, strings.NewReader(form.Encode()))
	if err != nil {
		return user{}, errGitHub
	}
	exchange.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var token struct {
		AccessToken string `json:"access_token"`
		TokenType   string `json:"token_type"`
		Scope       string `json:"scope"`
		Error       string `json:"error"`
	}
	if err := g.decode(exchange, &token); err != nil || token.Error != "" || token.AccessToken == "" ||
		!strings.EqualFold(token.TokenType, "bearer") || token.Scope != "" {
		return user{}, errGitHub
	}

	profile, err := http.NewRequestWithContext(ctx, http.MethodGet, githubProfile, nil)
	if err != nil {
		return user{}, errGitHub
	}
	profile.Header.Set("Authorization", "Bearer "+token.AccessToken)
	var result struct {
		ID    int64  `json:"id"`
		Login string `json:"login"`
	}
	if err := g.decode(profile, &result); err != nil || result.ID <= 0 ||
		strings.TrimSpace(result.Login) == "" || len(result.Login) > 100 {
		return user{}, errGitHub
	}
	return user{GitHubID: result.ID, Login: result.Login}, nil
}

func (g githubClient) decode(req *http.Request, dst any) error {
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "Chromastone")
	resp, err := g.http.Do(req)
	if err != nil {
		return errGitHub
	}
	defer resp.Body.Close()
	const limit = 64 << 10
	body, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || resp.StatusCode != http.StatusOK || len(body) > limit || json.Unmarshal(body, dst) != nil {
		return errGitHub
	}
	return nil
}
