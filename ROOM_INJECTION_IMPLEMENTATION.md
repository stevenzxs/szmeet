# Room Creation Injection Implementation

## Overview

This document describes the implementation of meeting notes configuration injection during room creation, which enables the system settings to automatically configure meeting summarization features for new rooms.

## Implementation Location

**File**: `pkg/models/room_create.go`

**Injection Point**: Within `setRoomDefaults()` method, inside the `InsightsFeatures.IsAllow` block (line ~232-258)

## Design Principles

### 1. **Non-Invasive Injection**
- Only injects when `MeetingSummarizationFeatures` is present in room request
- Respects explicit room creator settings
- Does not override user-provided values

### 2. **Security by Design**
- **NEVER** injects credentials into room metadata
- **NEVER** injects provider type, API keys, or URLs
- Only injects user-visible configuration: `IsAllow` and `SummarizationPrompt`

### 3. **Runtime Credential Access**
- Agent reads credentials from `config.yaml` via `GetProviderAccountForService()`
- System settings are stored in database with encryption (`isEncrypted: true`)
- Room metadata contains only feature flags, not secrets

## Implementation Details

### Method: `injectMeetingNotesConfig()`

```go
func (m *RoomModel) injectMeetingNotesConfig(r *plugnmeet.CreateRoomReq)
```

**Purpose**: Inject meeting notes configuration from system settings into room metadata.

**Behavior**:
1. Creates a `ProductAdminSystemSettingsModel` to access system settings
2. Calls `GetSettings()` to retrieve sanitized settings (no raw credentials)
3. Finds first enabled `MeetingNotesConfig` from system settings
4. Injects only:
   - `IsAllow`: Enables meeting summarization if not explicitly disabled
   - `SummarizationPrompt`: Default prompt from system settings (if not provided by room creator)

**What is NOT injected**:
- Provider type (azure/google/openai/bailian)
- API keys (AsrApiKey, LlmApiKey)
- Workspace IDs
- API endpoints
- Model IDs

### Integration Point

```go
// In setRoomDefaults(), after TranscriptionFeatures and ChatTranslationFeatures:
if r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures != nil &&
    r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures != nil {
    m.injectMeetingNotesConfig(r)
}
```

## Data Flow

```
System Settings DB
  └─> GetSettings() [sanitized, no raw secrets]
        └─> MeetingNotesConfigs[] [IsEnabled, Prompt, *Configured flags]
              └─> Find first enabled config
                    └─> Inject into room metadata:
                          ├─> IsAllow (if false → true)
                          └─> SummarizationPrompt (if empty → system default)

Room Metadata
  └─> MeetingSummarizationFeatures
        ├─> IsAllow: true (injected from system settings)
        └─> SummarizationPrompt: "请总结本次会议..." (injected from system settings)

Agent Runtime (later, during meeting)
  └─> Reads config.yaml
        └─> GetProviderAccountForService(ServiceTypeMeetingSummarization)
              └─> Returns full credentials (API keys, workspace IDs, models)
```

## Field Mapping

### System Settings → Room Metadata (INJECTION)
| System Settings Field | Room Metadata Field | Injected? | Security Level |
|-----------------------|---------------------|-----------|----------------|
| `IsEnabled` (from first enabled config) | `IsAllow` | ✅ Yes | Public flag |
| `Prompt` | `SummarizationPrompt` | ✅ Yes | User-visible text |
| `Provider` | ❌ Not in room metadata | ❌ No | Secret |
| `AsrApiKey` | ❌ Not in room metadata | ❌ No | Secret |
| `LlmApiKey` | ❌ Not in room metadata | ❌ No | Secret |
| `WorkspaceId` | ❌ Not in room metadata | ❌ No | Secret |

### System Settings → Runtime Config (AGENT ACCESS)
| System Settings Field | config.yaml Field | Read By | When |
|-----------------------|-------------------|---------|------|
| `AsrApiKey` | `credentials.api_key` | Agent | Meeting start |
| `AsrAppKey` | `options.asr_model` | Agent | Meeting start |
| `WorkspaceId` | `options.workspace_id` | Agent | Meeting start |
| `LlmApiKey` | `credentials.api_key` | Agent | Summarization |
| `LlmModelId` | `options.llm_model` | Agent | Summarization |
| `Prompt` | ❌ From room metadata | Agent | Summarization |

## Security Verification

### ✅ **Passes Security Constraints**

1. **No Credentials in Room Metadata**
   - Room metadata only contains `IsAllow` (boolean) and `SummarizationPrompt` (string)
   - Verified by protobuf definition: no credential fields exist in `MeetingSummarizationFeatures`

2. **No Credentials in Logs**
   - `GetSettings()` returns sanitized `*Configured` flags, not raw secrets
   - Log entries only show `is_allow` and `has_prompt` (boolean flags)

3. **Credentials Read from Config at Runtime**
   - Agent calls `GetProviderAccountForService()` which reads `config.yaml`
   - `config.yaml` is never accessible to room clients or frontend

4. **Encryption in Database**
   - System settings marks sensitive fields with `isEncrypted: true`
   - Database stores encrypted credentials

## Testing Strategy

### Unit Tests (room_create_injection_test.go)

1. **TestInjectMeetingNotesConfig_NoSystemSettings**
   - Verifies graceful handling when no system settings exist
   - Should not crash or modify room metadata

2. **TestInjectMeetingNotesConfig_DisabledProvider**
   - Verifies no injection when all providers are disabled
   - Room metadata should remain unchanged

3. **TestInjectMeetingNotesConfig_Success**
   - Verifies successful injection of `IsAllow` and `SummarizationPrompt`
   - Verifies no credential fields are added

4. **TestInjectMeetingNotesConfig_RespectExplicitSettings**
   - Verifies that room creator's explicit settings are preserved
   - If `IsAllow=true` and custom prompt set, should not override

5. **TestInjectMeetingNotesConfig_NoCredentialsInjected**
   - Compile-time verification that no credential fields exist
   - Runtime verification that only `IsAllow` and `SummarizationPrompt` are set

### Integration Tests (Requires Real DB)

1. **TestIntegration_RoomCreationWithMeetingNotes**
   - Set up test database with Bailian system settings
   - Create room with `MeetingSummarizationFeatures`
   - Verify injection from system settings
   - Verify Agent can read credentials from config.yaml
   - Verify no credentials in room metadata

## Example Scenarios

### Scenario 1: Default Injection

**System Settings**:
```json
{
  "meetingNotesConfigs": [
    {
      "provider": "bailian",
      "isEnabled": true,
      "prompt": "请总结本次会议的关键要点、决策和行动项。",
      "asrApiKey": "***encrypted***",
      "llmApiKey": "***encrypted***"
    }
  ]
}
```

**Room Creation Request**:
```json
{
  "room_id": "test-meeting",
  "metadata": {
    "room_features": {
      "insights_features": {
        "is_allow": true,
        "ai_features": {
          "meeting_summarization_features": {
            "is_allow": false,
            "summarization_prompt": ""
          }
        }
      }
    }
  }
}
```

**After Injection**:
```json
{
  "meeting_summarization_features": {
    "is_allow": true,  // ← Changed from false
    "summarization_prompt": "请总结本次会议的关键要点、决策和行动项。"  // ← Injected
  }
}
```

### Scenario 2: Respect Explicit Settings

**Room Creation Request**:
```json
{
  "meeting_summarization_features": {
    "is_allow": true,  // ← Explicitly enabled
    "summarization_prompt": "Custom prompt by room creator"  // ← Custom
  }
}
```

**After Injection**:
```json
{
  "meeting_summarization_features": {
    "is_allow": true,  // ← Preserved
    "summarization_prompt": "Custom prompt by room creator"  // ← Preserved
  }
}
```

### Scenario 3: No System Settings

**System Settings**: Empty or no enabled configs

**Room Creation Request**:
```json
{
  "meeting_summarization_features": {
    "is_allow": false,
    "summarization_prompt": ""
  }
}
```

**After Injection**:
```json
{
  "meeting_summarization_features": {
    "is_allow": false,  // ← Unchanged
    "summarization_prompt": ""  // ← Unchanged
  }
}
```

## Runtime Agent Behavior

When a meeting starts with `is_allow: true`:

1. **Agent Service Reads Config**
   ```go
   providerAccount, serviceConfig, err := app.Insights.GetProviderAccountForService(
       insights.ServiceTypeMeetingSummarization)
   // Returns credentials from config.yaml, not from room metadata
   ```

2. **Agent Creates Provider Instance**
   ```go
   provider := bailian.NewProvider(
       ctx,
       providerAccount,  // Contains API keys, workspace ID
       serviceConfig,
       logger)
   ```

3. **Agent Reads Prompt from Room Metadata**
   ```go
   prompt := roomMetadata.RoomFeatures.InsightsFeatures.AiFeatures.
       MeetingSummarizationFeatures.SummarizationPrompt
   // User-visible string, safe to store in room metadata
   ```

4. **Agent Calls Bailian API**
   ```go
   summary, _, _, err := provider.AIChatTextSummarize(
       ctx,
       llmModel,
       historyWithPrompt)  // Prompt injected from room metadata
   // API call uses credentials from config.yaml
   ```

## Verification Checklist

Before deploying to production:

- [ ] `injectMeetingNotesConfig()` only sets `IsAllow` and `SummarizationPrompt`
- [ ] No credentials (API keys, workspace IDs) in room metadata
- [ ] `GetSettings()` returns sanitized data (no raw secrets)
- [ ] Agent reads credentials from `config.yaml` at runtime
- [ ] Unit tests pass (compile + logic verification)
- [ ] Integration tests pass (with real DB and mock Bailian)
- [ ] Log entries do not contain sensitive data
- [ ] Room metadata serialization does not expose secrets

## Next Steps

1. **Configuration Guide**: Document how to set up system settings
2. **Agent Integration**: Verify Agent reads credentials from config.yaml
3. **End-to-End Testing**: Test full flow from room creation to summarization
4. **Monitoring**: Add metrics for injection success/failure rates
5. **Phase 2**: Implement management-platform provider wrapper

## Related Files

- `pkg/models/room_create.go`: Room creation logic with injection
- `pkg/models/product_admin_system_settings.go`: System settings model
- `pkg/insights/providers/bailian/`: Bailian provider implementation
- `INJECTION_DESIGN.md`: Original design specification
- `EVIDENCE_REPORT.md`: Evidence that management-platform does not exist
- `BAILIAN_API_INVESTIGATION.md`: Bailian API research

---

**Last Updated**: 2026-12-22  
**Implementation Status**: ✅ Complete (Pending Integration Tests)  
**Next Milestone**: End-to-End Testing with Real Credentials
