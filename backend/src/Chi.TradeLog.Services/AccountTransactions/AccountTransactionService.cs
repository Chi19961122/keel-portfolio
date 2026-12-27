using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Repositories.AccountTransactions;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Services.Mapping;

namespace Chi.TradeLog.Services.AccountTransactions;

/// <summary>
/// 資金帳本流水 Service 實作。
/// <para>
/// 兩項單一權威責任集中在本層：
/// (1) **租戶綁定**——寫入前以 <c>AccountExistsAsync(accountId, userId)</c> 驗帳戶歸屬，
///     不屬於即回 <c>null</c>（Controller 轉 404，不洩漏該帳戶是否存在）；
/// (2) **金額符號**——API 一律收正數金額，入庫符號**只由類型決定**
///     （payout 為正、其餘費用為負），來源金額的正負一律忽略。
/// </para>
/// </summary>
public class AccountTransactionService : IAccountTransactionService
{
    private readonly IAccountTransactionRepository _repository;
    private readonly ISettingsRepository _settingsRepository;

    /// <summary>
    /// 建立資金帳本流水 Service。
    /// </summary>
    public AccountTransactionService(
        IAccountTransactionRepository repository,
        ISettingsRepository settingsRepository)
    {
        _repository = repository;
        _settingsRepository = settingsRepository;
    }

    /// <summary>
    /// 依查詢資訊取得流水：將 InfoModel 轉為 Condition 查詢（以使用者為範圍），再轉為 Dto 回傳。
    /// </summary>
    public async Task<IReadOnlyList<AccountTransactionDto>> GetTransactionsAsync(
        AccountTransactionQueryInfo info,
        CancellationToken cancellationToken = default)
    {
        var condition = ServiceMapper.ToCondition(info);
        var data = await _repository.GetByConditionAsync(condition, cancellationToken);
        return data.Select(ServiceMapper.ToDto).ToArray();
    }

    /// <summary>
    /// 取得指定流水；找不到或不屬於該使用者時回傳 <c>null</c>。
    /// </summary>
    public async Task<AccountTransactionDto?> GetTransactionAsync(long id, long userId, CancellationToken cancellationToken = default)
    {
        var data = await _repository.GetByIdAsync(id, userId, cancellationToken);
        return data is null ? null : ServiceMapper.ToDto(data);
    }

    /// <summary>
    /// 新增一筆流水：驗證帳戶歸屬後依類型決定符號並寫入；帳戶不屬於使用者時回傳 <c>null</c>。
    /// </summary>
    public async Task<(AccountTransactionMutationResult Outcome, AccountTransactionDto? Transaction)> CreateTransactionAsync(
        SaveAccountTransactionInfo info,
        CancellationToken cancellationToken = default,
        Guid? requestId = null)
    {
        var account = await _settingsRepository.GetAccountAsync(info.AccountId, info.UserId, cancellationToken);
        if (account is null)
        {
            return (AccountTransactionMutationResult.NotFound, null);
        }

        // 階段相容性：評估中的帳戶不得記錄出金（規則與理由見 AccountStageTransactionRules）。
        if (AccountStageTransactionRules.IsAllowed(account.Stage, info.Type) is false)
        {
            return (AccountTransactionMutationResult.StageNotAllowed, null);
        }

        var dataModel = BuildDataModel(info);
        dataModel.UserId = info.UserId;
        dataModel.AccountId = info.AccountId;
        dataModel.Id = await _repository.InsertAsync(dataModel, cancellationToken, requestId);
        return (AccountTransactionMutationResult.Ok, ServiceMapper.ToDto(dataModel));
    }

    /// <summary>
    /// 更新指定流水：重新依類型決定符號並保留原帳戶（僅限本人資料）。
    /// 編輯同樣要過階段相容性檢查，否則新增被擋的組合仍可經由「先建立再改類型」繞過。
    /// </summary>
    public async Task<(AccountTransactionMutationResult Outcome, AccountTransactionDto? Transaction)> UpdateTransactionAsync(
        long id,
        SaveAccountTransactionInfo info,
        CancellationToken cancellationToken = default)
    {
        var existing = await _repository.GetByIdAsync(id, info.UserId, cancellationToken);
        if (existing is null)
        {
            return (AccountTransactionMutationResult.NotFound, null);
        }

        // 以流水**原本綁定**的帳戶判斷（帳戶不因編輯而改變，見下）。
        var account = await _settingsRepository.GetAccountAsync(existing.AccountId, info.UserId, cancellationToken);
        if (account is null)
        {
            return (AccountTransactionMutationResult.NotFound, null);
        }

        if (AccountStageTransactionRules.IsAllowed(account.Stage, info.Type) is false)
        {
            return (AccountTransactionMutationResult.StageNotAllowed, null);
        }

        var dataModel = BuildDataModel(info);
        dataModel.Id = id;
        dataModel.UserId = info.UserId;
        // 帳戶不因編輯而改變（避免把既有流水改綁到其他帳戶）。
        dataModel.AccountId = existing.AccountId;
        await _repository.UpdateAsync(dataModel, cancellationToken);
        return (AccountTransactionMutationResult.Ok, ServiceMapper.ToDto(dataModel));
    }

    /// <summary>
    /// 刪除指定使用者的指定流水；有刪到列時回傳 <c>true</c>。
    /// </summary>
    public async Task<bool> DeleteTransactionAsync(long id, long userId, CancellationToken cancellationToken = default)
    {
        var affected = await _repository.DeleteAsync(id, userId, cancellationToken);
        return affected > 0;
    }

    /// <summary>
    /// 由輸入資訊組出 DataModel（不含 Id / UserId / AccountId）：正規化類型與備註，並決定金額符號。
    /// </summary>
    private static AccountTransactionDataModel BuildDataModel(SaveAccountTransactionInfo info)
    {
        var type = info.Type.Trim();
        var note = string.IsNullOrWhiteSpace(info.Note) ? null : info.Note.Trim();

        return new AccountTransactionDataModel
        {
            Type = type,
            Amount = SignedAmount(type, info.Amount),
            OccurredOn = info.OccurredOn,
            Note = note,
        };
    }

    /// <summary>
    /// 依類型決定入庫金額的符號：payout 為正、其餘（費用）為負。
    /// 以絕對值為基準，故即使來源金額帶了負號也不會出現「負的費用＝收入」的錯誤資料。
    /// </summary>
    private static decimal SignedAmount(string type, decimal amount)
    {
        var magnitude = Math.Abs(amount);
        return AccountTransactionTypes.IsInflow(type) ? magnitude : -magnitude;
    }
}
