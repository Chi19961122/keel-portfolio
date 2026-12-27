using Chi.TradeLog.Services.AccountTransactions;
using Chi.TradeLog.Services.AiWrites;
using Chi.TradeLog.Services.ApiTokens;
using Chi.TradeLog.Services.Auth;
using Chi.TradeLog.Services.DailySummary;
using Chi.TradeLog.Services.Instruments;
using Chi.TradeLog.Services.Journal;
using Chi.TradeLog.Services.OAuth;
using Chi.TradeLog.Services.Sanitization;
using Chi.TradeLog.Services.Settings;
using Chi.TradeLog.Services.Trades;
using Chi.TradeLog.Services.Users;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Chi.TradeLog.Services.DependencyInjection;

/// <summary>
/// 業務邏輯層的 DI 註冊。
/// </summary>
public static class ServiceCollectionExtensions
{
    /// <summary>
    /// 註冊所有 Service。
    /// </summary>
    public static IServiceCollection AddApplicationServices(this IServiceCollection services)
    {
        services.AddScoped<ITradeService, TradeService>();
        services.AddScoped<ISettingsService, SettingsService>();
        services.AddScoped<IInstrumentService, InstrumentService>();
        services.AddScoped<IAccountTransactionService, AccountTransactionService>();
        services.AddScoped<ITradeJournalService, TradeJournalService>();
        services.AddScoped<IDailySummaryService, DailySummaryService>();
        // notes 消毒器：建構 HtmlSanitizer 與正則有固定成本，且無狀態，註冊為單例重複使用。
        services.TryAddSingleton<INotesSanitizer, NotesSanitizer>();
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<IUserService, UserService>();
        services.AddScoped<IPasswordResetService, PasswordResetService>();
        services.AddScoped<IApiTokenService, ApiTokenService>();
        services.AddScoped<ITradeStatsService, TradeStatsService>();
        services.AddScoped<IOAuthService, OAuthService>();
        services.AddScoped<IAiWriteService, AiWriteService>();
        // 系統時鐘（供密碼重設 token 到期判斷；可於測試以假時鐘取代）。
        services.TryAddSingleton(TimeProvider.System);
        return services;
    }
}
