# P0 上游构建与测试核验报告

日期：2026-12-14

| 检查项 | 结果 | 耗时 | 命令 |
| --- | --- | --- | --- |
| server-go-test-build | PASS | 148.0s | `docker run --rm -e SPEECHSDK_ROOT=/opt/speechsdk -e LD_LIBRARY_PATH=/opt/speechsdk/lib/x64 -e CGO_CFLAGS="-I/opt/speechsdk/include/c_api" -e CGO_LDFLAGS="-L/opt/speechsdk/lib/x64 -lMicrosoft.CognitiveServices.Speech.core" -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build -v D:/code/plugNmeet/.worktrees/p0-foundation/upstream/plugnmeet-server:/src -w /src mynaparrot/plugnmeet-server:base sh -c "go test ./... && go build ./..."` |
| recorder-go-test | PASS | 2.3s | `docker run --rm -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build -v D:/code/plugNmeet/.worktrees/p0-foundation/upstream/plugnmeet-recorder:/src -w /src golang:1.27 go test ./...` |
| client-install-test-build | PASS | 13.7s | `corepack pnpm install --frozen-lockfile && corepack pnpm run test && corepack pnpm run build` |

## 输出尾部

### server-go-test-build

```text
go: downloading github.com/at-wat/ebml-go v0.18.0
go: downloading github.com/tidwall/pretty v1.2.1
go: downloading github.com/tidwall/match v1.1.1
go: downloading github.com/googleapis/gax-go/v2 v2.19.0
go: downloading cloud.google.com/go/compute/metadata v0.9.0
go: downloading github.com/googleapis/enterprise-certificate-proxy v0.3.14
go: downloading go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp v0.70.0
go: downloading github.com/google/s2a-go v0.1.9
go: downloading go.opentelemetry.io/otel/trace v1.45.0
go: downloading github.com/felixge/httpsnoop v1.1.0
go: downloading go.opentelemetry.io/otel/metric v1.45.0
go: downloading go.opentelemetry.io/auto/sdk v1.2.1
```

### recorder-go-test

```text
$ docker run --rm -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build -v D:/code/plugNmeet/.worktrees/p0-foundation/upstream/plugnmeet-recorder:/src -w /src golang:1.27 go test ./...
?   	github.com/mynaparrot/plugnmeet-recorder	[no test files]
?   	github.com/mynaparrot/plugnmeet-recorder/pkg/app	[no test files]
?   	github.com/mynaparrot/plugnmeet-recorder/pkg/config	[no test files]
?   	github.com/mynaparrot/plugnmeet-recorder/pkg/controllers	[no test files]
?   	github.com/mynaparrot/plugnmeet-recorder/pkg/recorder	[no test files]
?   	github.com/mynaparrot/plugnmeet-recorder/pkg/services/nats	[no test files]
?   	github.com/mynaparrot/plugnmeet-recorder/pkg/utils	[no test files]
?   	github.com/mynaparrot/plugnmeet-recorder/version	[no test files]
```

### client-install-test-build

```text
846 |  
847 |  video:media-controls {
    |        ^
848 |    display: none !important;
849 |  }[39m
[33m[lightningcss minify] 'media-controls' is not recognized as a valid pseudo-class. Did you mean '::media-controls' (pseudo-element) or is this a typo?
852 |  }
853 |  
854 |  video:media-controls {
    |        ^
855 |    display: none !important;
856 |  }[39m
```
