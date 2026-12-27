using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.Settings;

/// <summary>
/// 以 Dapper 實作的設定 Repository。所有查詢與寫入皆以 user_id 為範圍（多租戶隔離）。
/// </summary>
public class SettingsRepository : ISettingsRepository
{
    private readonly IDbConnectionFactory _connectionFactory;

    // snake_case 欄位以 AS 明確對應到 DataModel 的 PascalCase 屬性。
    private const string AccountSelectColumns = """
        user_id     AS UserId,
        id          AS Id,
        platform_id AS PlatformId,
        name        AS Name,
        plan_size   AS PlanSize,
        stage       AS Stage,
        status      AS Status,
        opened_on   AS OpenedOn,
        archived_at AS ArchivedAt
        """;

    /// <summary>
    /// 建立設定 Repository。
    /// </summary>
    public SettingsRepository(IDbConnectionFactory connectionFactory)
    {
        _connectionFactory = connectionFactory;
    }

    /// <summary>
    /// 取得指定使用者的所有平台，依名稱排序。
    /// </summary>
    public async Task<IReadOnlyList<PlatformDataModel>> GetPlatformsAsync(long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var rows = await connection.QueryAsync<PlatformDataModel>(new CommandDefinition(
            "SELECT user_id AS UserId, id AS Id, name AS Name FROM platforms WHERE user_id = @userId ORDER BY name;",
            new { userId }, cancellationToken: cancellationToken));
        return rows.AsList();
    }

    /// <summary>
    /// 取得指定使用者的所有帳戶。
    /// </summary>
    public async Task<IReadOnlyList<AccountDataModel>> GetAccountsAsync(long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var rows = await connection.QueryAsync<AccountDataModel>(new CommandDefinition(
            $"SELECT {AccountSelectColumns} FROM accounts WHERE user_id = @userId ORDER BY name;",
            new { userId }, cancellationToken: cancellationToken));
        return rows.AsList();
    }

    /// <summary>
    /// 依 id 取得指定使用者的單一帳戶；找不到（或不屬於該使用者）時回傳 <c>null</c>。
    /// </summary>
    public async Task<AccountDataModel?> GetAccountAsync(string id, long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<AccountDataModel>(new CommandDefinition(
            $"SELECT {AccountSelectColumns} FROM accounts WHERE id = @id AND user_id = @userId;",
            new { id, userId }, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 取得指定使用者的所有標籤。
    /// </summary>
    public async Task<IReadOnlyList<string>> GetTagsAsync(long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var rows = await connection.QueryAsync<string>(new CommandDefinition(
            "SELECT name FROM tags WHERE user_id = @userId ORDER BY name;",
            new { userId }, cancellationToken: cancellationToken));
        return rows.AsList();
    }

    /// <summary>
    /// 取得指定使用者的紀律規則 JSON；未設定時回傳 <c>null</c>。
    /// </summary>
    public async Task<string?> GetDisciplineRulesAsync(long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteScalarAsync<string?>(new CommandDefinition(
            "SELECT discipline_rules::text FROM app_settings WHERE user_id = @userId;",
            new { userId }, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 更新指定使用者的紀律規則 JSON（該列不存在時新增該列），回傳受影響列數。
    /// </summary>
    public async Task<int> UpdateDisciplineRulesAsync(long userId, string rulesJson, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteAsync(new CommandDefinition(
            """
            INSERT INTO app_settings (user_id, discipline_rules) VALUES (@userId, @rulesJson::jsonb)
            ON CONFLICT (user_id) DO UPDATE SET discipline_rules = EXCLUDED.discipline_rules;
            """,
            new { userId, rulesJson }, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 判斷指定使用者是否擁有該平台。
    /// </summary>
    public async Task<bool> PlatformExistsAsync(string id, long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteScalarAsync<bool>(new CommandDefinition(
            "SELECT EXISTS(SELECT 1 FROM platforms WHERE id = @id AND user_id = @userId);",
            new { id, userId }, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 判斷指定使用者是否擁有該帳戶。
    /// </summary>
    public async Task<bool> AccountExistsAsync(string id, long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteScalarAsync<bool>(new CommandDefinition(
            "SELECT EXISTS(SELECT 1 FROM accounts WHERE id = @id AND user_id = @userId);",
            new { id, userId }, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 新增平台（含 user_id）。
    /// </summary>
    public async Task InsertPlatformAsync(PlatformDataModel platform, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        await connection.ExecuteAsync(new CommandDefinition(
            "INSERT INTO platforms (user_id, id, name) VALUES (@UserId, @Id, @Name);", platform,
            cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 刪除指定使用者的平台（帳戶由外鍵串接刪除），並在同一 transaction 內
    /// 一併刪除其底下所有帳戶的日記；找不到平台時 Rollback，一列都不動。
    /// <para>
    /// <b>日記必須在刪平台之前撈</b>：<c>platforms→accounts</c> 是 CASCADE，
    /// 平台一刪，底下帳戶就不見了，之後再也查不出「哪些 account_id 曾屬於這個平台」，
    /// 那些日記就永遠留在資料庫裡且 UI 不可達。
    /// </para>
    /// <para>
    /// <b>多租戶</b>：子查詢與日記刪除都帶 <c>user_id = @userId</c>。
    /// <c>journal_entries</c> 對 <c>accounts</c> 沒有外鍵，別人的 user_id 配我的 account_id
    /// 是插得進去的真實資料形狀（見 <c>TradeDeleteJournalLinkageTests</c>），
    /// 少了租戶條件就會刪到別人的日記。
    /// </para>
    /// </summary>
    /// <returns>受影響的平台列數，以及被連帶刪除的日記列數。</returns>
    public async Task<(int PlatformsDeleted, int JournalsDeleted)> DeletePlatformWithJournalsAsync(
        string id, long userId, CancellationToken cancellationToken = default)
    {
        const string deleteJournalsSql = """
            DELETE FROM journal_entries j
            WHERE j.user_id = @userId
              AND j.account_id IN (
                  SELECT a.id FROM accounts a
                  WHERE a.user_id = @userId AND a.platform_id = @id
              );
            """;

        // legacy（Migration 0029 回填時對不到交易的舊日記副本）同樣以 account_id 為鍵、對 accounts 無外鍵，
        // cascade 收不到它，必須與 journal_entries 一起在刪平台之前刪掉。
        const string deleteLegacyJournalsSql = """
            DELETE FROM journal_entries_legacy l
            WHERE l.user_id = @userId
              AND l.account_id IN (
                  SELECT a.id FROM accounts a
                  WHERE a.user_id = @userId AND a.platform_id = @id
              );
            """;

        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var journalsDeleted = await connection.ExecuteAsync(new CommandDefinition(
            deleteJournalsSql, new { id, userId }, transaction, cancellationToken: cancellationToken));

        // 不計入回傳的日記列數：legacy 列是 journal_entries 孤兒的副本，計入會重複計算同一則日記。
        await connection.ExecuteAsync(new CommandDefinition(
            deleteLegacyJournalsSql, new { id, userId }, transaction, cancellationToken: cancellationToken));

        var platformsDeleted = await connection.ExecuteAsync(new CommandDefinition(
            "DELETE FROM platforms WHERE id = @id AND user_id = @userId;", new { id, userId },
            transaction, cancellationToken: cancellationToken));

        if (platformsDeleted == 0)
        {
            // 找不到（或不屬於此使用者）：把「一列都沒動」交給 transaction 保證，
            // 而不是靠敘述順序碰巧正確。
            //
            // 誠實註記：帳戶版的同一段有測試守著（見
            // NeverDeletesJournals_WhenAccountDeleteFindsNothing），平台版**沒有**。
            // 要讓這裡的日記刪除命中、平台刪除卻落空，需要「我的帳戶掛在別人的平台底下」
            // ——accounts→platforms 的外鍵只比對 id、不含 user_id，所以資料層插得進去，
            // 但 CreateAccountAsync 會先驗平台歸屬，正常流程產不出這種列。
            // 保留這段是防禦，不是已驗證的行為；別因為「看起來刪不到東西」就把它拿掉。
            await transaction.RollbackAsync(cancellationToken);
            return (0, 0);
        }

        await transaction.CommitAsync(cancellationToken);
        return (platformsDeleted, journalsDeleted);
    }

    /// <summary>
    /// 更新指定使用者的平台名稱，回傳受影響列數。
    /// </summary>
    public async Task<int> UpdatePlatformNameAsync(string id, long userId, string name, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteAsync(new CommandDefinition(
            "UPDATE platforms SET name = @name WHERE id = @id AND user_id = @userId;", new { id, userId, name },
            cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 更新指定使用者的帳戶（名稱與 prop firm 生命週期欄位），回傳受影響列數。
    /// 呼叫端（Service）負責先讀出既有值並合併，本層一律整列覆寫。
    /// </summary>
    public async Task<int> UpdateAccountAsync(AccountDataModel account, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteAsync(new CommandDefinition(
            """
            UPDATE accounts SET
                name = @Name,
                plan_size = @PlanSize,
                stage = @Stage,
                status = @Status,
                opened_on = @OpenedOn,
                archived_at = @ArchivedAt
            WHERE id = @Id AND user_id = @UserId;
            """,
            account, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 新增帳戶（含 user_id 與 prop firm 生命週期欄位）。
    /// </summary>
    public async Task InsertAccountAsync(AccountDataModel account, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        await connection.ExecuteAsync(new CommandDefinition(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@UserId, @Id, @PlatformId, @Name, @PlanSize, @Stage, @Status, @OpenedOn);
            """,
            account, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 刪除指定使用者的帳戶，並在同一 transaction 內一併刪除該帳戶的日記；
    /// 找不到帳戶（或不屬於該使用者）時 Rollback，一列都不動。
    /// <para>
    /// <b>為什麼連帶刪日記</b>：所有日記查詢都以帳戶為範圍，帳戶一旦消失，
    /// 底下的日記就變成 UI 永遠查不到、也刪不掉的懸掛資料。呼叫端（Service）已保證
    /// 帳戶底下沒有交易才會走到這裡，所以殘留的日記必然屬於「沒有交易的鍵」——
    /// 那正是使用者在無交易帳戶上寫過的日記，隨帳戶一起收走是一致的語意。
    /// </para>
    /// <para>
    /// <b>多租戶</b>：日記刪除帶 <c>user_id = @userId</c>。<c>journal_entries</c> 對
    /// <c>accounts</c> 沒有外鍵，「別人的 user_id ＋ 我的 account_id」是插得進去的真實形狀
    /// （見 <c>TradeDeleteJournalLinkageTests</c>），少了租戶條件就會刪到別人的日記。
    /// </para>
    /// </summary>
    /// <returns>受影響的帳戶列數，以及被連帶刪除的日記列數。</returns>
    public async Task<(int AccountsDeleted, int JournalsDeleted)> DeleteAccountWithJournalsAsync(
        string id, long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var journalsDeleted = await connection.ExecuteAsync(new CommandDefinition(
            "DELETE FROM journal_entries WHERE user_id = @userId AND account_id = @id;",
            new { id, userId }, transaction, cancellationToken: cancellationToken));

        // legacy（Migration 0029 的孤兒副本）同樣以 account_id 為鍵、無外鍵，帳戶刪除的 cascade 收不到它。
        // 不計入回傳的日記列數：legacy 列是 journal_entries 孤兒的副本，計入會重複計算同一則日記。
        await connection.ExecuteAsync(new CommandDefinition(
            "DELETE FROM journal_entries_legacy WHERE user_id = @userId AND account_id = @id;",
            new { id, userId }, transaction, cancellationToken: cancellationToken));

        var accountsDeleted = await connection.ExecuteAsync(new CommandDefinition(
            "DELETE FROM accounts WHERE id = @id AND user_id = @userId;", new { id, userId },
            transaction, cancellationToken: cancellationToken));

        if (accountsDeleted == 0)
        {
            // 找不到（或不屬於此使用者）：把「一列都沒動」交給 transaction 保證。
            // 這不是多餘的——日記的 DELETE 排在前面，且它會命中「我的日記掛在不是我的
            // account_id 上」這種列（journal_entries 對 accounts 沒有外鍵，那種列插得進去）。
            // 少了 Rollback，回 404 的請求會靜默刪掉使用者的日記。
            await transaction.RollbackAsync(cancellationToken);
            return (0, 0);
        }

        await transaction.CommitAsync(cancellationToken);
        return (accountsDeleted, journalsDeleted);
    }

    /// <summary>
    /// 為指定使用者新增標籤（衝突時略過），回傳是否新增。
    /// </summary>
    public async Task<bool> InsertTagAsync(long userId, string name, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var affected = await connection.ExecuteAsync(new CommandDefinition(
            "INSERT INTO tags (user_id, name) VALUES (@userId, @name) ON CONFLICT DO NOTHING;",
            new { userId, name }, cancellationToken: cancellationToken));
        return affected > 0;
    }

    /// <summary>
    /// 刪除指定使用者的標籤，回傳受影響列數。
    /// </summary>
    public async Task<int> DeleteTagAsync(long userId, string name, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteAsync(new CommandDefinition(
            "DELETE FROM tags WHERE user_id = @userId AND name = @name;",
            new { userId, name }, cancellationToken: cancellationToken));
    }
}
