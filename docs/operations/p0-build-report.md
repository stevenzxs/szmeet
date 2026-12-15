# P0 上游构建与测试核验报告

日期：2026-12-15

| 检查项 | 结果 | 耗时 | 命令 |
| --- | --- | --- | --- |
| server-go-test-build | FAIL | 0.2s | `docker run --rm -e SPEECHSDK_ROOT=/opt/speechsdk -e LD_LIBRARY_PATH=/opt/speechsdk/lib/x64 -e CGO_CFLAGS="-I/opt/speechsdk/include/c_api" -e CGO_LDFLAGS="-L/opt/speechsdk/lib/x64 -lMicrosoft.CognitiveServices.Speech.core" -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build -v D:/code/plugNmeet/upstream/plugnmeet-server:/src -w /src mynaparrot/plugnmeet-server:base@sha256:0ba248499ebf4c1a8eb2a531d9529af2ff2346b09bc6cab643d16ead9d3fb3cf sh -c "go test ./... && go build ./..."` |
| recorder-go-test | FAIL | 0.3s | `docker run --rm -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build -v D:/code/plugNmeet/upstream/plugnmeet-recorder:/src -w /src golang:1.27 go test ./...` |
| client-install-test-build | PASS | 16.8s | `corepack pnpm install --frozen-lockfile && corepack pnpm run test && corepack pnpm run build` |

## 输出尾部

### server-go-test-build

```text
$ docker run --rm -e SPEECHSDK_ROOT=/opt/speechsdk -e LD_LIBRARY_PATH=/opt/speechsdk/lib/x64 -e CGO_CFLAGS=-I/opt/speechsdk/include/c_api -e CGO_LDFLAGS=-L/opt/speechsdk/lib/x64 -lMicrosoft.CognitiveServices.Speech.core -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build -v D:/code/plugNmeet/upstream/plugnmeet-server:/src -w /src mynaparrot/plugnmeet-server:base@sha256:0ba248499ebf4c1a8eb2a531d9529af2ff2346b09bc6cab643d16ead9d3fb3cf sh -c go test ./... && go build ./...
failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; check if the path is correct and if the daemon is running: open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.
```

### recorder-go-test

```text
$ docker run --rm -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build -v D:/code/plugNmeet/upstream/plugnmeet-recorder:/src -w /src golang:1.27 go test ./...
failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; check if the path is correct and if the daemon is running: open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.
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
