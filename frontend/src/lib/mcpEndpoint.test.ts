import { describe, expect, it } from 'vitest';
import { claudeCodeCommand, mcpEndpointUrl } from './mcpEndpoint';

describe('mcpEndpointUrl', () => {
  it('同網域與本機分離部署都指向 /mcp', () => {
    expect(mcpEndpointUrl('https://example.invalid')).toBe('https://example.invalid/mcp');
    expect(mcpEndpointUrl('http://localhost:5079')).toBe('http://localhost:5079/mcp');
    expect(mcpEndpointUrl('http://localhost:5079/')).toBe('http://localhost:5079/mcp');
  });

  it('mock 模式或壞掉的設定回傳 null', () => {
    expect(mcpEndpointUrl(undefined)).toBeNull();
    expect(mcpEndpointUrl('')).toBeNull();
    expect(mcpEndpointUrl('not a url')).toBeNull();
  });
});

describe('claudeCodeCommand', () => {
  it('組出使用者層級、帶授權標頭的 Claude Code 指令', () => {
    expect(claudeCodeCommand('http://localhost:5079/mcp', 'keel_pat_abc'))
      .toBe("claude mcp add --transport http --scope user keel http://localhost:5079/mcp --header 'Authorization: Bearer keel_pat_abc'");
  });
});
