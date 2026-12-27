/**
 * Keel MCP 端點網址（給 AI 工具連線用）。後端在同一個網域時就是 `<網域>/mcp`；
 * 本機開發前後端分開時以 API 位址為準。沒有後端（mock 模式）時回傳 null。
 */
export function mcpEndpointUrl(apiBaseUrl: string | undefined | null): string | null {
  if (!apiBaseUrl) return null;
  try {
    return new URL('/mcp', apiBaseUrl).toString();
  } catch {
    return null;
  }
}

/**
 * Claude Code 的一行設定指令。金鑰只在建立當下顯示，所以這段指令也只在那個對話框出現。
 * 用單引號包住標頭值，PowerShell 與 macOS/Linux 的 shell 都不會展開其中內容。
 * 帶 `--scope user`：存成使用者層級設定，在任何資料夾開 Claude Code 都能用；
 * 不帶時預設只在執行指令的那個資料夾有效。
 */
export function claudeCodeCommand(endpoint: string, token: string): string {
  return `claude mcp add --transport http --scope user keel ${endpoint} --header 'Authorization: Bearer ${token}'`;
}
