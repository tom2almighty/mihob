package db

import (
	"path/filepath"
	"testing"
	"time"
)

func TestDatabaseStatsVacuumAndCleanup(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer store.Close()

	stats, err := store.GetDatabaseStats()
	if err != nil {
		t.Fatalf("GetDatabaseStats: %v", err)
	}
	if stats.DBSizeBytes <= 0 || stats.PageSize <= 0 || stats.JournalMode == "" {
		t.Fatalf("unexpected db stats: %+v", stats)
	}
	if _, ok := stats.TableCounts["nodes"]; !ok {
		t.Fatalf("expected nodes table count in stats: %+v", stats.TableCounts)
	}

	before, after, err := store.VacuumAndCheckpoint()
	if err != nil {
		t.Fatalf("VacuumAndCheckpoint: %v", err)
	}
	if before <= 0 || after <= 0 {
		t.Fatalf("unexpected vacuum sizes: before=%d after=%d", before, after)
	}

	tDel, lDel, err := store.CleanupMaintenanceData(30, true)
	if err != nil {
		t.Fatalf("CleanupMaintenanceData: %v", err)
	}
	if tDel != 0 || lDel != 0 {
		t.Fatalf("expected 0 deleted on empty db, got traffic=%d logs=%d", tDel, lDel)
	}
}

func TestTrafficAndDomainRangeAndClearAllCleanup(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer store.Close()

	// Seed hourly traffic across 3 days
	for _, bkt := range []string{"2026-01-10 08:00", "2026-01-15 12:00", "2026-01-20 18:00"} {
		if _, err := store.db.Exec(`INSERT INTO traffic_hourly(bucket, node_id, upload, download) VALUES(?, 1, 10, 20)`, bkt); err != nil {
			t.Fatalf("insert traffic_hourly: %v", err)
		}
		if _, err := store.db.Exec(`INSERT INTO traffic_user_hourly(bucket, user_id, upload, download) VALUES(?, 1, 10, 20)`, bkt); err != nil {
			t.Fatalf("insert traffic_user_hourly: %v", err)
		}
	}

	// Range delete only middle day
	n, err := store.PruneTrafficHistoryRange("2026-01-15 00:00", "2026-01-15 23:00")
	if err != nil {
		t.Fatalf("PruneTrafficHistoryRange: %v", err)
	}
	if n != 2 {
		t.Fatalf("expected 2 rows deleted in range, got %d", n)
	}

	// Clear remaining hourly traffic
	n, err = store.ClearAllTrafficHistory()
	if err != nil {
		t.Fatalf("ClearAllTrafficHistory: %v", err)
	}
	if n != 4 {
		t.Fatalf("expected 4 remaining rows cleared, got %d", n)
	}

	// Seed daily domain traffic across 3 days
	for _, day := range []string{"2026-02-01", "2026-02-05", "2026-02-10"} {
		ts, _ := time.Parse("2006-01-02", day)
		if err := store.RecordDomainTrafficBatch(1, []DomainTrafficEntry{
			{UserID: 1, Domain: "example.com", Upload: 100, Download: 200},
		}, ts); err != nil {
			t.Fatalf("RecordDomainTrafficBatch: %v", err)
		}
	}

	// Range delete [2026-02-01, 2026-02-05]
	dDel, err := store.PruneDomainTrafficRange("2026-02-01", "2026-02-05")
	if err != nil {
		t.Fatalf("PruneDomainTrafficRange: %v", err)
	}
	if dDel != 2 {
		t.Fatalf("expected 2 domain rows deleted in range, got %d", dDel)
	}

	// Clear remaining domain traffic
	dDel, err = store.ClearAllDomainTraffic()
	if err != nil {
		t.Fatalf("ClearAllDomainTraffic: %v", err)
	}
	if dDel != 1 {
		t.Fatalf("expected 1 remaining domain row cleared, got %d", dDel)
	}
}

func TestPruneOrphanDeletedNodesUsesNotExists(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "orphan.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer store.Close()

	if _, err := store.db.Exec(`INSERT INTO deleted_nodes(id, name) VALUES(10, 'kept'), (11, 'orphan')`); err != nil {
		t.Fatalf("insert deleted_nodes: %v", err)
	}
	if _, err := store.db.Exec(`INSERT INTO traffic_hourly(bucket, node_id, upload, download) VALUES('2026-03-01 00:00', 10, 5, 5)`); err != nil {
		t.Fatalf("insert traffic_hourly: %v", err)
	}
	removed, err := store.PruneOrphanDeletedNodes()
	if err != nil {
		t.Fatalf("PruneOrphanDeletedNodes: %v", err)
	}
	if removed != 1 {
		t.Fatalf("expected 1 orphan deleted_node removed, got %d", removed)
	}
	var count int
	if err := store.rdb().QueryRow(`SELECT COUNT(*) FROM deleted_nodes WHERE id = 10`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("expected referenced deleted_node 10 kept, count=%d err=%v", count, err)
	}
}
