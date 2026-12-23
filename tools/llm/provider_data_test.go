package llm_test

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/lumm2509/pocketbomb/tools/llm"
)

// What a provider gave to be sent back returns to it unchanged, and to no other one.
func TestProviderDataRoundTrip(t *testing.T) {
	scenarios := []struct {
		name        string
		provider    string
		contentType string
		body        string
		stream      bool
		expected    string // the assistant message of the next request
		usage       llm.Usage
	}{
		{
			"anthropic", "anthropic", "application/json",
			`{"model":"m","content":[{"type":"thinking","thinking":"","signature":"sig"},{"type":"redacted_thinking","data":"xyz"},{"type":"tool_use","id":"t1","name":"a","input":{}}],"stop_reason":"tool_use","usage":{"input_tokens":3,"cache_creation_input_tokens":20,"cache_read_input_tokens":100,"output_tokens":5}}`,
			false,
			`{"role":"assistant","content":[{"type":"thinking","thinking":"","signature":"sig"},{"type":"redacted_thinking","data":"xyz"},{"type":"tool_use","id":"t1","name":"a","input":{}}]}`,
			llm.Usage{InputTokens: 123, OutputTokens: 5, CacheReadTokens: 100, CacheWriteTokens: 20},
		},
		{
			"anthropic stream", "anthropic", "text/event-stream",
			sseBody(
				`data: {"type":"message_start","message":{"model":"m","usage":{"input_tokens":3,"cache_creation_input_tokens":20,"cache_read_input_tokens":100,"output_tokens":1}}}`,
				`data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}`,
				`data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hm"}}`,
				`data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig"}}`,
				`data: {"type":"content_block_stop","index":0}`,
				`data: {"type":"content_block_start","index":1,"content_block":{"type":"redacted_thinking","data":"xyz"}}`,
				`data: {"type":"content_block_stop","index":1}`,
				`data: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"t1","name":"a","input":{}}}`,
				`data: {"type":"content_block_stop","index":2}`,
				`data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":5}}`,
				`data: {"type":"message_stop"}`,
			),
			true,
			`{"role":"assistant","content":[{"type":"thinking","thinking":"hm","signature":"sig"},{"type":"redacted_thinking","data":"xyz"},{"type":"tool_use","id":"t1","name":"a","input":{}}]}`,
			llm.Usage{InputTokens: 123, OutputTokens: 5, CacheReadTokens: 100, CacheWriteTokens: 20},
		},
		{
			"gemini", "gemini", "application/json",
			`{"candidates":[{"content":{"parts":[{"functionCall":{"id":"t1","name":"a","args":{}},"thoughtSignature":"sig"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":10,"cachedContentTokenCount":8,"candidatesTokenCount":2}}`,
			false,
			`{"role":"model","parts":[{"functionCall":{"id":"t1","name":"a","args":{}},"thoughtSignature":"sig"}]}`,
			llm.Usage{InputTokens: 10, OutputTokens: 2, CacheReadTokens: 8},
		},
		{
			"gemini stream", "gemini", "text/event-stream",
			sseBody(`data: {"candidates":[{"content":{"parts":[{"functionCall":{"id":"t1","name":"a","args":{}},"thoughtSignature":"sig"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":10,"cachedContentTokenCount":8,"candidatesTokenCount":2}}`),
			true,
			`{"role":"model","parts":[{"functionCall":{"id":"t1","name":"a","args":{}},"thoughtSignature":"sig"}]}`,
			llm.Usage{InputTokens: 10, OutputTokens: 2, CacheReadTokens: 8},
		},
		{
			"openai", "openai", "application/json",
			`{"choices":[{"message":{"tool_calls":[{"id":"t1","function":{"name":"a","arguments":"{}"}}]},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":10,"completion_tokens":2,"prompt_tokens_details":{"cached_tokens":8}}}`,
			false,
			`{"role":"assistant","content":null,"tool_calls":[{"id":"t1","type":"function","function":{"name":"a","arguments":"{}"}}]}`,
			llm.Usage{InputTokens: 10, OutputTokens: 2, CacheReadTokens: 8},
		},
	}

	for _, s := range scenarios {
		t.Run(s.name, func(t *testing.T) {
			srv := newFakeServer(t, 200, s.contentType, s.body)
			client := newTestClient(t, llm.Config{Provider: s.provider, BaseURL: srv.URL, DefaultModel: "m"})
			request := &llm.Request{Messages: []llm.Message{llm.UserText("hi")}}

			var resp *llm.Response
			var err error
			if s.stream {
				var stream llm.Stream
				if stream, err = client.Stream(context.Background(), request); err == nil {
					defer stream.Close()
					resp, err = llm.Accumulate(stream)
				}
			} else {
				resp, err = client.Generate(context.Background(), request)
			}
			if err != nil {
				t.Fatal(err)
			}
			if resp.Usage != s.usage {
				t.Fatalf("Expected usage %+v, got %+v", s.usage, resp.Usage)
			}

			// the message survives being stored
			stored, err := json.Marshal(resp.Message)
			if err != nil {
				t.Fatal(err)
			}
			var message llm.Message
			if err := json.Unmarshal(stored, &message); err != nil {
				t.Fatal(err)
			}
			foreign := llm.Part{Type: llm.PartTypeReasoning, ProviderData: &llm.ProviderData{Provider: "other", Data: json.RawMessage(`{"no":1}`)}}
			message.Parts = append(message.Parts, foreign)

			request.Messages = append(request.Messages, message)
			_, _ = client.Generate(context.Background(), request)

			var sent struct {
				Messages []json.RawMessage `json:"messages"`
				Contents []json.RawMessage `json:"contents"`
			}
			if err := json.Unmarshal([]byte(srv.last(t).Body), &sent); err != nil {
				t.Fatal(err)
			}
			assertJSON(t, s.expected, append(sent.Messages, sent.Contents...)[1])
		})
	}
}
