FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS ui
ENV VITE_PORTFOLIO=true VITE_API_BASE_URL=/
RUN --mount=type=bind,source=frontend,target=/ui,rw \
    --mount=type=cache,target=/root/.npm \
    cd /ui && npm ci --ignore-scripts --no-fund --no-audit && npm run build:api && cp -R dist /site

FROM mcr.microsoft.com/dotnet/sdk:10.0@sha256:20ea3ff66cb468380b277c332b64cf816a385e44179a11f43fbd9385de4b0f60 AS build
RUN --mount=type=bind,source=backend/src,target=/src,rw \
    --mount=type=cache,target=/root/.nuget/packages \
    cd /src && dotnet publish Chi.TradeLog.Api/Chi.TradeLog.Api.csproj -c Release -p:UseAppHost=false -p:DebugType=None -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0@sha256:482bca7e7729e4a3231f67968b91a9ae167943e8d9f1c9b3e8f4ec0216c3afeb AS aspnet
FROM postgres:17-trixie@sha256:00bac32e99d4924150fa2a55aa5ae7ef0cea493b04f9484af55219ca20152a57
WORKDIR /app
ENV DOTNET_ROOT=/usr/share/dotnet ASPNETCORE_HTTP_PORTS=8080 ASPNETCORE_ENVIRONMENT=Production \
    DOTNET_EnableDiagnostics=0 DOTNET_gcServer=0 DOTNET_GCHeapHardLimit=0x0C000000 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 TZ=Asia/Taipei
COPY --from=aspnet /usr/share/dotnet /usr/share/dotnet
RUN ln -s /usr/share/dotnet/dotnet /usr/local/bin/dotnet \
    && useradd -r -U -M -d /nonexistent -s /usr/sbin/nologin keel_reader
RUN --mount=type=bind,from=build,source=/out,target=/artifacts/api \
    --mount=type=bind,from=ui,source=/site,target=/artifacts/ui \
    --mount=type=bind,source=deploy,target=/artifacts/deploy \
    cp -a /artifacts/api/. /app/ && mkdir -p wwwroot deploy \
    && cp -a /artifacts/ui/. wwwroot/ && cp -a /artifacts/deploy/. deploy/ \
    && chmod -R a+rX,go-w /app && chmod 0555 /app/deploy/start.sh
# PID 1 only initializes and supervises. PostgreSQL and ASP.NET run as different unprivileged users.
EXPOSE 8080
STOPSIGNAL SIGTERM
ENTRYPOINT ["/app/deploy/start.sh"]
