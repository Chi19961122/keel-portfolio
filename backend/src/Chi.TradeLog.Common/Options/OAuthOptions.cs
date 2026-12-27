namespace Chi.TradeLog.Common.Options;

/// <summary>
/// MCP OAuth 設定物件（Options）— 綁定 appsettings 的 <c>OAuth</c> 區段。
/// Keel 後端兼任 OAuth 授權伺服器，讓 claude.ai 網頁、手機與桌面版以登入方式連上 <c>/mcp</c>。
/// </summary>
public class OAuthOptions
{
    /// <summary>
    /// 設定區段名稱。
    /// </summary>
    public const string SectionName = "OAuth";

    /// <summary>
    /// MCP 端點路徑（相對於 <see cref="Issuer"/>）。
    /// </summary>
    public const string McpPath = "/mcp";

    /// <summary>
    /// 授權伺服器識別碼（issuer），也是網站對外的根網址，例如 <c>https://keel.example</c>（不含結尾斜線）。
    /// 未設定時 OAuth 停用：<c>/mcp</c> 的 401 不帶探索資訊，只能用個人存取金鑰。
    /// 正式環境以環境變數 <c>OAuth__Issuer</c> 設定。
    /// </summary>
    public string Issuer { get; set; } = string.Empty;

    /// <summary>
    /// 信任的客戶端身分文件（CIMD）網域。只接受這些網域上、以 HTTPS 提供的 <c>client_id</c>。
    /// </summary>
    public string[] TrustedClientHosts { get; set; } = ["claude.ai"];

    /// <summary>
    /// 授權碼有效秒數（一次性）。
    /// </summary>
    public int AuthorizationCodeSeconds { get; set; } = 60;

    /// <summary>
    /// 存取通行證有效分鐘數。
    /// </summary>
    public int AccessTokenMinutes { get; set; } = 60;

    /// <summary>
    /// 換發通行證有效天數；每次換發都輪替並重新起算。
    /// </summary>
    public int RefreshTokenDays { get; set; } = 30;

    /// <summary>
    /// 是否已啟用 OAuth（已設定 <see cref="Issuer"/>）。
    /// </summary>
    public bool IsEnabled => string.IsNullOrWhiteSpace(Issuer) is false;

    /// <summary>
    /// 去掉結尾斜線後的 issuer。
    /// </summary>
    public string NormalizedIssuer => Issuer.TrimEnd('/');

    /// <summary>
    /// MCP 伺服器的標準網址（RFC 8707 resource，也是 Protected Resource Metadata 的 <c>resource</c>）。
    /// </summary>
    public string Resource => NormalizedIssuer + McpPath;
}
