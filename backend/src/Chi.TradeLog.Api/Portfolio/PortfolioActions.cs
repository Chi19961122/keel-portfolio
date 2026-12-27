using Chi.TradeLog.Api.Controllers;
using Microsoft.AspNetCore.Mvc.ApplicationModels;

namespace Chi.TradeLog.Api.Portfolio;

/// <summary>
/// 在 MVC 建立路由前移除所有未列出的 action。原始寫入流程仍可在獨立的測試主機驗證。
/// </summary>
internal class PortfolioActions : IApplicationModelConvention
{
    private static readonly HashSet<(Type Controller, string Action)> Allowed =
    [
        (typeof(AuthController), nameof(AuthController.LoginAsync)),
        (typeof(AuthController), nameof(AuthController.RefreshAsync)),
        (typeof(SettingsController), nameof(SettingsController.GetSettingsAsync)),
        (typeof(InstrumentsController), nameof(InstrumentsController.GetInstrumentsAsync)),
        (typeof(TradesController), nameof(TradesController.GetTradesAsync)),
        (typeof(TradesController), nameof(TradesController.GetAverageLossAsync)),
        (typeof(JournalController), nameof(JournalController.GetTradeJournalAsync)),
        (typeof(JournalController), nameof(JournalController.GetAllTradeJournalsAsync)),
        (typeof(JournalController), nameof(JournalController.GetDailySummariesAsync)),
        (typeof(JournalController), nameof(JournalController.GetDailySummaryAsync)),
        (typeof(JournalController), nameof(JournalController.GetTradeTextAsync)),
        (typeof(JournalController), nameof(JournalController.GetDailyTextAsync)),
    ];

    public void Apply(ApplicationModel application)
    {
        foreach (var controller in application.Controllers.ToArray())
        {
            foreach (var action in controller.Actions.ToArray())
            {
                if (!Allowed.Contains((controller.ControllerType.AsType(), action.ActionMethod.Name)))
                {
                    controller.Actions.Remove(action);
                }
            }

            if (controller.Actions.Count == 0)
            {
                application.Controllers.Remove(controller);
            }
        }
    }
}
