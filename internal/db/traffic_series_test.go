package db

import (
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/mihob/mihob/internal/model"
)

func TestQueryEntityTrafficSeriesTopNAndFilter(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer store.Close()

	// Create 7 nodes and record hourly traffic for each
	nowBucket := time.Now().UTC().Format("2006-01-02 15:00")
	var nodeIDs []int64
	for i := 1; i <= 7; i++ {
		n := &model.Node{
			Name:    fmt.Sprintf("Node-%d", i),
			Host:    fmt.Sprintf("n%d.example.com", i),
			Enabled: true,
		}
		if err := store.CreateNode(n); err != nil {
			t.Fatalf("create node %d: %v", i, err)
		}
		nodeIDs = append(nodeIDs, n.ID)
		// Higher index => more traffic so ordering is deterministic
		if err := store.RecordTrafficHourly(n.ID, int64(i*100), int64(i*200)); err != nil {
			t.Fatalf("record traffic node %d: %v", i, err)
		}
	}

	win, err := ResolveTrafficWindow("24h", "", "", time.UTC, time.Now().UTC())
	if err != nil {
		t.Fatalf("resolve window: %v", err)
	}
	series, err := store.QueryTrafficSeries(win)
	if err != nil {
		t.Fatalf("query traffic series: %v", err)
	}
	buckets := make([]string, len(series))
	for i, p := range series {
		buckets[i] = p.Bucket
	}

	// Default Top-5 + Others folding when > 5 nodes exist
	topSeries, err := store.QueryNodeTrafficSeries(win, buckets, nil, 5)
	if err != nil {
		t.Fatalf("query top node series: %v", err)
	}
	if len(topSeries) != 6 {
		t.Fatalf("expected 5 top nodes + 1 other bucket, got %d", len(topSeries))
	}
	if topSeries[0].Name != "Node-7" || topSeries[0].Total != 2100 {
		t.Fatalf("unexpected top node: %+v", topSeries[0])
	}
	other := topSeries[5]
	if !other.IsOther || other.OtherCount != 2 || other.Total != (300+600) {
		t.Fatalf("unexpected other bucket: %+v", other)
	}
	if len(other.Points) != 1 || other.Points[0].Bucket != nowBucket {
		t.Fatalf("unexpected other points: %+v", other.Points)
	}

	// Explicit filter picks specific lower-traffic nodes directly without Others
	filtered, err := store.QueryNodeTrafficSeries(win, buckets, []int64{nodeIDs[0], nodeIDs[1]}, 5)
	if err != nil {
		t.Fatalf("query filtered node series: %v", err)
	}
	if len(filtered) != 2 {
		t.Fatalf("expected 2 filtered nodes, got %d", len(filtered))
	}
	if filtered[0].Name != "Node-2" || filtered[1].Name != "Node-1" {
		t.Fatalf("unexpected filtered ordering: %+v", filtered)
	}

	// Verify timezone re-bucketing and custom range (2026-03-14 17:00 UTC -> 2026-03-15 01:00 +08:00)
	shanghai := time.FixedZone("Asia/Shanghai", 8*3600)
	if _, err := store.db.Exec(
		`INSERT INTO traffic_hourly(bucket, node_id, upload, download) VALUES('2026-03-14 17:00', ?, 500, 1500)`,
		nodeIDs[0],
	); err != nil {
		t.Fatalf("insert cross-midnight bucket: %v", err)
	}
	customWin1d, err := ResolveTrafficWindow("custom", "2026-03-15", "2026-03-15", shanghai, time.Date(2026, 3, 20, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("resolve custom 1d window: %v", err)
	}
	if customWin1d.ByDay || len(customWin1d.Buckets) != 24 {
		t.Fatalf("expected hourly 24 buckets for 1d custom range, got byDay=%v len=%d", customWin1d.ByDay, len(customWin1d.Buckets))
	}
	customSeries1d, err := store.QueryTrafficSeries(customWin1d)
	if err != nil {
		t.Fatalf("query custom 1d series: %v", err)
	}
	if customSeries1d[1].Bucket != "2026-03-15 01:00" || customSeries1d[1].Upload != 500 || customSeries1d[1].Download != 1500 {
		t.Fatalf("unexpected re-bucketed point at 01:00 +08:00: %+v", customSeries1d[1])
	}

	customWinMulti, err := ResolveTrafficWindow("custom", "2026-03-14", "2026-03-16", shanghai, time.Date(2026, 3, 20, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("resolve custom multi-day window: %v", err)
	}
	if !customWinMulti.ByDay || len(customWinMulti.Buckets) != 3 {
		t.Fatalf("expected daily 3 buckets for 3d custom range, got byDay=%v len=%d", customWinMulti.ByDay, len(customWinMulti.Buckets))
	}
	nodeStatsMulti, err := store.QueryNodeTrafficByRange(customWinMulti, 10)
	if err != nil {
		t.Fatalf("query custom multi-day node stats: %v", err)
	}
	if len(nodeStatsMulti) != 1 || nodeStatsMulti[0].Total != 2000 {
		t.Fatalf("unexpected custom multi-day node stats: %+v", nodeStatsMulti)
	}
}

func TestResolveTrafficWindowDSTAndSQLBreakdownAggregation(t *testing.T) {
	ny, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Fatalf("load America/New_York: %v", err)
	}
	// 2026-03-08 is US DST spring-forward (23-hour day). Must still return 3 calendar days.
	dstWin, err := ResolveTrafficWindow("custom", "2026-03-07", "2026-03-09", ny, time.Date(2026, 3, 15, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("ResolveTrafficWindow DST: %v", err)
	}
	if len(dstWin.Buckets) != 3 || dstWin.Buckets[2] != "2026-03-09" {
		t.Fatalf("expected 3 DST-safe buckets ending 2026-03-09, got %v", dstWin.Buckets)
	}
	if _, fixed := fixedDayOffsetSeconds(dstWin); fixed {
		t.Fatal("expected DST-crossing window not to use fixed UTC offset SQL grouping")
	}

	// Fixed-offset Asia/Shanghai SQL day aggregation matches hourly rows.
	shanghai, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		t.Fatalf("load Asia/Shanghai: %v", err)
	}
	store, err := Open(filepath.Join(t.TempDir(), "sqlagg.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer store.Close()

	node := &model.Node{Name: "HK", Host: "hk.example.com", Enabled: true}
	if err := store.CreateNode(node); err != nil {
		t.Fatalf("CreateNode: %v", err)
	}
	// 2026-03-14 17:00 UTC == 2026-03-15 01:00 +08:00, and 2026-03-15 02:00 UTC == 2026-03-15 10:00 +08:00
	for _, bkt := range []string{"2026-03-14 17:00", "2026-03-15 02:00"} {
		if _, err := store.db.Exec(`INSERT INTO traffic_hourly(bucket, node_id, upload, download) VALUES(?, ?, 100, 200)`, bkt, node.ID); err != nil {
			t.Fatalf("insert traffic_hourly: %v", err)
		}
	}
	win, err := ResolveTrafficWindow("custom", "2026-03-14", "2026-03-16", shanghai, time.Date(2026, 3, 20, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("ResolveTrafficWindow shanghai: %v", err)
	}
	if off, fixed := fixedDayOffsetSeconds(win); !fixed || off != 8*3600 {
		t.Fatalf("expected fixed +28800s offset for Asia/Shanghai, got fixed=%v off=%d", fixed, off)
	}
	bd, err := store.QueryTrafficBreakdownFiltered(win, "normal", 0, 0)
	if err != nil {
		t.Fatalf("QueryTrafficBreakdownFiltered: %v", err)
	}
	if len(bd.Records) != 1 || bd.Records[0].Bucket != "2026-03-15" || bd.Records[0].Upload != 200 || bd.Records[0].Download != 400 {
		t.Fatalf("unexpected SQL-aggregated breakdown record: %+v", bd.Records)
	}
	bdAbn, err := store.QueryTrafficBreakdownFiltered(win, "abnormal", 0, 0)
	if err != nil {
		t.Fatalf("QueryTrafficBreakdownFiltered abnormal: %v", err)
	}
	if len(bdAbn.Records) != 0 {
		t.Fatalf("expected 0 abnormal records, got %+v", bdAbn.Records)
	}
}
