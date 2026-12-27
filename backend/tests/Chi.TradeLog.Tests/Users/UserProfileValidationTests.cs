using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Validators;
using FluentAssertions;
using FluentValidation.Results;
using Xunit;

namespace Chi.TradeLog.Tests.Users;

/// <summary>
/// 自助註冊、編輯個人資料與管理員的建立、更新共用可登入及可寫入的帳號格式。
/// </summary>
public class UserProfileValidationTests
{
    private static IEnumerable<ValidationResult> Validate(string name, string email)
    {
        yield return new CreateUserParameterValidator().Validate(new CreateUserParameter { Name = name, Email = email });
        yield return new UpdateUserParameterValidator().Validate(new UpdateUserParameter { Name = name, Email = email });
        yield return new UpdateProfileParameterValidator().Validate(new UpdateProfileParameter { Name = name, Email = email });
        yield return new RegisterParameterValidator().Validate(new RegisterParameter
        {
            DisplayName = name,
            Email = email,
            Password = "ValidForTestOnly",
        });
    }

    [Fact]
    public void Validate_ExactDatabaseLimits_AcceptsAllPaths()
    {
        const string suffix = "@example.invalid";
        var email = new string('a', 256 - suffix.Length) + suffix;
        Validate(new string('名', 128), email).Should().OnlyContain(result => result.IsValid);
    }

    [Fact]
    public void Validate_OverLimit_ReportsBothFieldsBeforeWriting()
    {
        const string suffix = "@example.invalid";
        var email = new string('a', 257 - suffix.Length) + suffix;
        foreach (var result in Validate(new string('名', 129), email))
        {
            result.Errors.Should().Contain(error => error.PropertyName == "Name" || error.PropertyName == "DisplayName");
            result.Errors.Should().Contain(error => error.PropertyName == "Email");
        }
    }

    [Theory]
    [InlineData("first last@example.invalid")]
    [InlineData("a@example. invalid")]
    [InlineData("a@@company")]
    [InlineData("a@ ")]
    [InlineData(" @company")]
    [InlineData("missing-domain@")]
    public void Validate_UnusableLoginAddress_RejectsAllPaths(string email)
    {
        Validate("使用者", email).Should().OnlyContain(result => !result.IsValid);
    }

    [Fact]
    public void Validate_InternalDomain_RemainsSupported()
    {
        Validate("使用者", "name+desk@company").Should().OnlyContain(result => result.IsValid);
    }
}
