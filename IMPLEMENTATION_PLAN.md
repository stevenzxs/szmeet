# Full Discussion Download Implementation Plan

**Task ID**: task_c85994dee4d1  
**Dispatch ID**: ctx_09f58c612b4e  
**Base**: origin/main (c4af37f)  
**Reference**: UI PR #84 v1.15  

## Executive Summary

Implement complete transcription preservation in meeting minutes downloads, supporting >32 KiB and >10,000 Chinese characters while maintaining existing analysis behavior for normal-length meetings.

## Architecture Overview

### Current State
- `insights_meeting_snapshot.go`: Captures live transcript with 32 KiB analysis budget
- `insights_meeting_minutes_document.go`: Renders Markdown with extraction-only content
- Analysis input is bounded; export follows same limit
- `meetingSummaryMaxBytes = 32 * 1024` gates both analysis and storage

### Target State
- **Live snapshot**: Preserve literal ordered final text separately from normalized analysis input
- **Rendering**: Insert `## 讨论内容：` section with full original text, indented to prevent Markdown interpretation
- **Over-budget**: Skip provider invocation, mark reason explicitly, preserve all transcript
- **History**: Freeze complete original on archive, adapt old caches on read without mutation
- **Storage**: Verify existing `LONGTEXT` columns support >65,535 bytes

## Implementation Tasks

### Task 1: Live Snapshot with Full Transcript (TDD)

#### 1.1 Write Failing Integration Test

**File**: `upstream/plugnmeet-server/pkg/models/insights_meeting_summary_integration_test.go`

Add new test: `TestGenerateMeetingSummaryFullDiscussionOverBudget`

```go
// Test fixture with >32768 UTF-8 bytes AND >10000 Chinese characters
// - Verify exact section equality (full bodies preserved)
// - Verify pending tail inclusion
// - Verify same-time post-cutoff exclusion
// - Verify zero provider calls (over budget)
// - Expect current implementation to fail with ErrSummaryTooLarge
```

**Synthetic Data Requirements**:
- 350+ entries × ~100 Chinese characters each = >35,000 characters, >100 KiB UTF-8
- Pre-cutoff pending entry
- Post-cutoff excluded entry
- Expected provider calls: 0

**Expected Initial Failure**: `ErrSummaryTooLarge` from `meetingAnalysisTranscript`

#### 1.2 Extend Data Structures

**File**: `upstream/plugnmeet-server/pkg/models/insights_meeting_snapshot.go`

```go
// Add to meetingSnapshot
type transcriptCapture struct {
    literalBodies   []string        // Full original text, ordered
    normalizedInput string          // Bounded analysis input
    overBudget      bool           // Analysis budget exceeded
}

// Update transcriptSnapshot signature
func (m meetingSnapshot) transcriptCapture(ctx context.Context, cutoff int64) (*transcriptCapture, error)
```

#### 1.3 Extend Render Input

**File**: `upstream/plugnmeet-server/pkg/models/insights_meeting_minutes_document.go`

```go
type meetingMinutesRenderInput struct {
    Topic        string
    StartAt      *time.Time
    EndAt        *time.Time
    Participants []meetingMinutesParticipant
    Extraction   *insights.MeetingMinutesExtraction
    Discussion   []string  // EXISTING: full literal bodies
    OverBudget   bool      // EXISTING: skip analysis, mark reason
}
```

**Note**: `Discussion` and `OverBudget` fields already exist. No schema change needed for render input.

#### 1.4 Update Snapshot Logic

**File**: `upstream/plugnmeet-server/pkg/models/insights_meeting_snapshot.go`

```go
func (m meetingSnapshot) transcriptCapture(ctx context.Context, cutoff int64) (*transcriptCapture, error) {
    entries, err := m.transcriptSnapshot(ctx, cutoff)
    if err != nil {
        return nil, err
    }
    
    bodies := snapshotBodies(entries)
    normalizedInput, overBudget := meetingAnalysisTranscript(bodies)
    
    return &transcriptCapture{
        literalBodies:   bodies,
        normalizedInput: normalizedInput,
        overBudget:      overBudget,
    }, nil
}
```

#### 1.5 Update In-Meeting Summary Generation

**File**: `upstream/plugnmeet-server/pkg/models/insights_meeting_summary.go`

Update `GenerateMeetingSummary` to:
1. Call `transcriptCapture` instead of `transcript`
2. Skip provider when `overBudget == true`
3. Pass `literalBodies` and `overBudget` to `renderMeetingMinutesDocument`

```go
// In GenerateMeetingSummary
capture, err := snapshot.transcriptCapture(ctx, cutoff)
if err != nil {
    return "", err
}

var extraction *insights.MeetingMinutesExtraction
if !capture.overBudget && capture.normalizedInput != "" {
    // Call provider with normalizedInput
    extraction, err = m.generateMeetingSummaryContent(...)
    if err != nil {
        return "", err
    }
}

content, err := renderMeetingMinutesDocument(meetingMinutesRenderInput{
    Topic:        roomMeta.RoomTitle,
    StartAt:      startAt,
    EndAt:        endAt,
    Participants: participants,
    Extraction:   extraction,
    Discussion:   capture.literalBodies,
    OverBudget:   capture.overBudget,
})
```

#### 1.6 Verify Document Rendering

**File**: `upstream/plugnmeet-server/pkg/models/insights_meeting_minutes_document.go`

Rendering logic already exists:
- `writeMeetingDiscussion` inserts `## 讨论内容：` with indented bodies
- `renderMeetingMinutesDocument` handles `OverBudget` flag

**Verification**:
- Run test: expect pass
- Verify section order: `参会:` → `## 讨论内容：` → `## 讨论要点：`
- Verify over-budget message appears in `讨论要点` section
- Verify full literal bodies in `讨论内容` section

---

### Task 2: Frozen History and Old Document Adapter (TDD)

#### 2.1 Write Failing History Integration Test

**File**: `upstream/plugnmeet-server/pkg/models/insights_meeting_minutes_jobs_integration_test.go`

Add new test: `TestArchiveJobFullDiscussionAndLegacyAdapter`

```go
// Synthetic history case:
// - >32 KiB, >10,000 Chinese characters
// - Persist entries via archive
// - Run archive job (publishReadyMinutes)
// - Verify minutes_content in DB contains full transcript
// - Fresh service restart (new InsightsModel instance)
// - Reread via GetMeetingMinutesDocument
// - Verify complete ordered output
// - Verify zero provider calls on reread
//
// Legacy adapter:
// - Create old ready cache without archived originals
// - Verify HTTP history contract returns adapted content
// - Verify no mutation of existing cache
```

**Expected Initial Failure**: Archive job writes truncated content or fails to persist >32 KiB

#### 2.2 Extend Database Schema (Verification Only)

**File**: `upstream/plugnmeet-server/pkg/dbmodels/meeting_minutes.go`

Verify existing schema:
```go
type MeetingMinutes struct {
    // ... existing fields
    Content string `gorm:"type:LONGTEXT;column:minutes_content"` // Should support >16 MiB
}
```

**Verification Script**: Write standalone test to confirm column capacity

```go
func TestMariaDBColumnCapacity(t *testing.T) {
    // Connect to disposable MariaDB 12.3 instance
    // Insert record with >65,535 bytes in minutes_content
    // Read back and verify exact equality
    // Confirm column type is LONGTEXT
}
```

#### 2.3 Update Archive Job

**File**: `upstream/plugnmeet-server/pkg/models/insights_meeting_minutes_jobs.go`

Update `publishReadyMinutes` to:
1. Use same `transcriptCapture` logic as live generation
2. Store full content in `minutes_content` (already `LONGTEXT`)
3. Preserve `content` field for backward compatibility

```go
func (m *InsightsModel) publishReadyMinutes(ctx context.Context, doc *dbmodels.MeetingMinutes) error {
    // ... existing metadata extraction
    
    snapshot := meetingSnapshot{
        archive: minutesArchive{db: m.db, roomID: doc.RoomID, tableID: doc.RoomTableID, sid: doc.RoomSID},
        redis:   m.rds,
    }
    
    capture, err := snapshot.transcriptCapture(ctx, maxInt64)
    if err != nil {
        return err
    }
    
    var extraction *insights.MeetingMinutesExtraction
    if !capture.overBudget && capture.normalizedInput != "" {
        // Call provider if within budget
        extraction, err = m.generateMeetingSummaryContent(...)
        // Handle errors...
    }
    
    fullContent, err := renderMeetingMinutesDocument(meetingMinutesRenderInput{
        Topic:        roomMeta.RoomTitle,
        StartAt:      startAt,
        EndAt:        endAt,
        Participants: participants,
        Extraction:   extraction,
        Discussion:   capture.literalBodies,
        OverBudget:   capture.overBudget,
    })
    
    // Atomic update: set both Content and MinutesContent
    return m.db.Model(doc).Updates(map[string]interface{}{
        "content":         fullContent,  // For backward compatibility
        "minutes_content": fullContent,  // Primary storage
        "finished":        true,
    }).Error
}
```

#### 2.4 Adapt Legacy Caches on Read

**File**: `upstream/plugnmeet-server/pkg/models/insights_meeting_minutes_jobs.go` or `insights_minutes.go`

```go
func (m *InsightsModel) GetMeetingMinutesDocument(ctx context.Context, roomID string, tableID uint64) (string, error) {
    var doc dbmodels.MeetingMinutes
    if err := m.db.WithContext(ctx).First(&doc, "room_id = ? AND room_table_id = ?", roomID, tableID).Error; err != nil {
        return "", err
    }
    
    if !doc.Finished {
        return "", ErrMinutesNotReady
    }
    
    // Primary: use minutes_content if present
    if doc.Content != "" {
        return doc.Content, nil
    }
    
    // Legacy adapter: reconstruct from archived entries if available
    snapshot := meetingSnapshot{
        archive: minutesArchive{db: m.db, roomID: doc.RoomID, tableID: doc.RoomTableID, sid: doc.RoomSID},
        redis:   m.rds,
    }
    
    capture, err := snapshot.transcriptCapture(ctx, maxInt64)
    if err != nil {
        return "", err
    }
    
    // Reconstruct with available data, mark missing sections
    // DO NOT write back to DB
    return renderMeetingMinutesDocument(meetingMinutesRenderInput{
        Topic:        "未记录", // Metadata not available
        Participants: nil,
        Extraction:   nil,
        Discussion:   capture.literalBodies,
        OverBudget:   false,
    })
}
```

#### 2.5 Verify Column Capacity

**File**: `upstream/plugnmeet-server/pkg/models/insights_meeting_minutes_persistence_test.go` (new)

```go
func TestMeetingMinutesLongTextCapacity(t *testing.T) {
    // Skip if no TEST_MYSQL_DSN
    dsn := os.Getenv("TEST_MYSQL_DSN")
    if dsn == "" {
        t.Skip("requires TEST_MYSQL_DSN for MariaDB 12.3 column verification")
    }
    
    db, err := gorm.Open(mysql.Open(dsn), &gorm.Config{})
    require.NoError(t, err)
    require.NoError(t, db.AutoMigrate(&dbmodels.MeetingMinutes{}))
    
    // Generate >100 KiB test content
    largeContent := strings.Repeat("测试数据", 20000) // ~60 KiB UTF-8
    require.Greater(t, len(largeContent), 65535)
    
    doc := &dbmodels.MeetingMinutes{
        RoomID:      "test-room",
        RoomTableID: 1,
        RoomSID:     "test-sid",
        Content:     largeContent,
        Finished:    true,
    }
    require.NoError(t, db.Create(doc).Error)
    
    var retrieved dbmodels.MeetingMinutes
    require.NoError(t, db.First(&retrieved, doc.ID).Error)
    require.Equal(t, largeContent, retrieved.Content)
    
    // Verify column type
    var columnType string
    db.Raw("SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = ? AND COLUMN_NAME = ?",
        "meeting_minutes", "minutes_content").Scan(&columnType)
    require.Equal(t, "longtext", strings.ToLower(columnType))
}
```

---

### Task 3: Verification and Review Handoff

#### 3.1 Run All Tests

```bash
cd upstream/plugnmeet-server
go test -v ./pkg/models -run TestGenerateMeetingSummaryFullDiscussionOverBudget
go test -v ./pkg/models -run TestArchiveJobFullDiscussionAndLegacyAdapter
go test -v ./pkg/models -run TestMeetingMinutesLongTextCapacity
go test -v ./pkg/models  # All existing tests must pass
go build ./cmd/plugnmeet-server
```

#### 3.2 Update Contracts

**File**: `contracts/insights-minutes.md` (or create if missing)

Document:
- New `## 讨论内容：` section in download format
- Over-budget behavior: analysis skipped, reason marked
- Legacy cache adaptation on read
- Storage capacity: `LONGTEXT` supports >16 MiB
- Zero provider calls for over-budget meetings

#### 3.3 Evidence Report

**File**: `TASK_EVIDENCE_REPORT.md`

```markdown
# Task Evidence Report

## Test Results
- TestGenerateMeetingSummaryFullDiscussionOverBudget: PASS
- TestArchiveJobFullDiscussionAndLegacyAdapter: PASS
- TestMeetingMinutesLongTextCapacity: PASS
- Existing test suite: PASS (count)

## Fixture Boundaries
- Live integration: 350+ entries, >100 KiB UTF-8, >35,000 Chinese chars
- History integration: Same scale, fresh service restart
- Pending tail: pre-cutoff entry after request start
- Post-cutoff exclusion: verified

## Pending Review Items
- [ ] Code review: snapshot logic, rendering, archive job
- [ ] Verify existing production `minutes_content` column is LONGTEXT
- [ ] Confirm rollback plan (no schema change needed)
- [ ] Performance: >100 KiB transcript rendering latency
```

#### 3.4 Open PR

```bash
git checkout -b feat/minutes-full-discussion
git add upstream/plugnmeet-server/pkg/models/
git add contracts/insights-minutes.md
git add TASK_EVIDENCE_REPORT.md
git commit -m "feat(insights): preserve full discussion in minutes download

Ref: UI PR #84 v1.15, task_c85994dee4d1

- Extend transcriptSnapshot to capture literal bodies separately from
  analysis input
- Skip provider invocation when transcript exceeds 32 KiB budget
- Insert '## 讨论内容：' section with indented original text
- Archive job freezes complete content in LONGTEXT column
- Legacy cache adapter reconstructs from entries without mutation
- Integration tests: >32 KiB, >10,000 Chinese chars, zero provider calls

Tests: TestGenerateMeetingSummaryFullDiscussionOverBudget,
       TestArchiveJobFullDiscussionAndLegacyAdapter,
       TestMeetingMinutesLongTextCapacity"

git push origin feat/minutes-full-discussion
gh pr create --base main --title "feat(insights): 会议纪要完整讨论内容下载" \
  --body "实现 UI PR #84 v1.15 后端契约：完整转写保留、超预算标记、历史冻结与适配。

## 变更范围
- 会中与历史下载：新增 \`## 讨论内容：\` 段落，保留全部原文
- 超 32 KiB：跳过分析调用，明确标记原因
- 存储：复用现有 LONGTEXT 列，支持 >65,535 字节
- 兼容：旧缓存按需适配，不回写

## 测试
- 合成数据：>100 KiB UTF-8, >35,000 中文字符
- 覆盖：会中截点、pending 排空、历史重启、旧缓存适配
- 隔离：无真实会议访问，无部署

Ref: https://github.com/stevenzxs/szmeet/pull/84"
```

---

## Rollback Plan

No schema migration required. Rollback steps:
1. Revert code changes
2. Existing `minutes_content` column remains usable
3. Old caches continue to work (legacy adapter not invoked)

## Non-Goals (Out of Scope)

- ❌ Deployment to production
- ❌ Merge to main (requires review approval)
- ❌ UI changes (handled separately in PR #84)
- ❌ Real meeting testing
- ❌ Bailian/Azure provider changes
- ❌ Performance optimization for >1 MiB transcripts

## Success Criteria

- [x] Plan documented with TDD workflow
- [ ] Test 1: Live snapshot >32 KiB passes
- [ ] Test 2: History archive and reread passes
- [ ] Test 3: Column capacity verified
- [ ] All existing tests pass
- [ ] PR opened against main
- [ ] Evidence report generated
- [ ] No deployment or merge (pending review)

## Timeline Estimate

- Task 1: 2-3 hours (test + snapshot + render)
- Task 2: 2-3 hours (test + archive + adapter + capacity)
- Task 3: 1 hour (evidence + PR)
- **Total**: 5-7 hours

## Dependencies

- Disposable JetStream (TEST_NATS_URL)
- Disposable Redis (TEST_REDIS_HOST)
- Optional: Disposable MariaDB 12.3 (TEST_MYSQL_DSN) for column verification
