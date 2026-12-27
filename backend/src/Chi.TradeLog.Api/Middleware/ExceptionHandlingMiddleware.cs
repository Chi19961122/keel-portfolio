using Chi.TradeLog.Common;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Middleware;

/// <summary>
/// 統一例外處理 middleware — 攔截未處理的例外，回傳標準化的 ProblemDetails。
/// </summary>
public class ExceptionHandlingMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<ExceptionHandlingMiddleware> _logger;

    /// <summary>
    /// 建立例外處理 middleware。
    /// </summary>
    public ExceptionHandlingMiddleware(
        RequestDelegate next,
        ILogger<ExceptionHandlingMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    /// <summary>
    /// 執行 middleware。
    /// </summary>
    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await _next(context);
        }
        catch (BadHttpRequestException ex) when (!context.Response.HasStarted)
        {
            // 包含沒有 Content-Length 而在讀取過程中超限的請求。不要回傳原始內容。
            context.Response.StatusCode = ex.StatusCode;
            context.Response.ContentLength = 0;
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            // 瀏覽器已斷線，不再嘗試回應。
        }
        catch (TradeAmountException ex) when (context.Response.HasStarted is false)
        {
            var field = ex.RowIndex is int index ? $"Trades[{index}].{ex.Field}" : ex.Field;
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            await context.Response.WriteAsJsonAsync(new ValidationProblemDetails(new Dictionary<string, string[]>
            {
                [field] = [ex.Message],
            })
            {
                Title = "交易金額超過可儲存範圍。",
                Status = StatusCodes.Status400BadRequest,
            });
        }
        catch (WriteConflictException) when (context.Response.HasStarted is false)
        {
            context.Response.StatusCode = StatusCodes.Status409Conflict;
            await context.Response.WriteAsJsonAsync(new ValidationProblemDetails(new Dictionary<string, string[]>
            {
                ["RequestId"] = ["這次操作先前已完成，請先核對原紀錄。"],
            })
            {
                Title = "這次操作已完成，資料已變更，請核對原紀錄。",
                Status = StatusCodes.Status409Conflict,
            });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "處理請求時發生未預期的例外：{Path}", context.Request.Path);

            var problem = new ProblemDetails
            {
                Title = "伺服器發生未預期的錯誤",
                Status = StatusCodes.Status500InternalServerError,
            };

            context.Response.StatusCode = StatusCodes.Status500InternalServerError;
            context.Response.ContentType = "application/problem+json";
            await context.Response.WriteAsJsonAsync(problem);
        }
    }
}
