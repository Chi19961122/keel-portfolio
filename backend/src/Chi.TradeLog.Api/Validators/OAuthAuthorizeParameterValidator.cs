using Chi.TradeLog.Api.Models.Parameters;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// OAuth 授權請求參數的長度上限檢查；OAuth 語意（PKCE、回呼網址、範圍）由 <c>OAuthService</c> 依規格檢查。
/// </summary>
public class OAuthAuthorizeParameterValidator : AbstractValidator<OAuthAuthorizeParameter>
{
    /// <summary>
    /// 建立驗證規則。
    /// </summary>
    public OAuthAuthorizeParameterValidator()
    {
        RuleFor(parameter => parameter.ResponseType).MaximumLength(32);
        RuleFor(parameter => parameter.ClientId).MaximumLength(512);
        RuleFor(parameter => parameter.RedirectUri).MaximumLength(2048);
        RuleFor(parameter => parameter.CodeChallenge).MaximumLength(128);
        RuleFor(parameter => parameter.CodeChallengeMethod).MaximumLength(16);
        RuleFor(parameter => parameter.Scope).MaximumLength(256);
        RuleFor(parameter => parameter.Resource).MaximumLength(512);
        RuleFor(parameter => parameter.State).MaximumLength(1024);
    }
}
