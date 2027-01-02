package db

import (
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"github.com/mihob/mihob/internal/crypto"
	"github.com/mihob/mihob/internal/model"
)

func scanUser(row interface{ Scan(...any) error }) (*model.User, error) {
	var u model.User
	var enabled int
	var policyJSON string
	var lastResetAt sql.NullTime
	var expireAt sql.NullTime
	var templateID sql.NullInt64
	err := row.Scan(
		&u.ID, &u.Username, &u.Email, &u.UUID, &u.Password,
		&u.SSKey16, &u.SSKey32, &u.SudokuV2Key, &u.SubToken, &enabled, &policyJSON,
		&u.TrafficLimit, &u.TrafficUsed, &u.UploadUsed, &u.DownloadUsed,
		&u.TrafficResetCycle, &u.TrafficResetDay, &lastResetAt,
		&expireAt, &templateID, &u.Remark, &u.CreatedAt, &u.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	u.Enabled = enabled == 1
	u.TrafficResetCycle = model.NormalizeUserResetCycle(u.TrafficResetCycle)
	if u.TrafficResetDay < 1 || u.TrafficResetDay > 31 {
		u.TrafficResetDay = 1
	}
	if policyJSON != "" && policyJSON != "{}" {
		_ = json.Unmarshal([]byte(policyJSON), &u.AccessPolicy)
	}
	u.AccessPolicy.Normalize()
	if lastResetAt.Valid {
		t := lastResetAt.Time
		u.LastResetAt = &t
	}
	if expireAt.Valid {
		t := expireAt.Time
		u.ExpireAt = &t
	}
	if templateID.Valid {
		v := templateID.Int64
		u.TemplateID = &v
	}
	u.NodeIDs = []int64{}
	return &u, nil
}

const userSelectSQL = `
SELECT id, username, email, uuid, password, ss_key_16, ss_key_32, sudoku_v2_key, sub_token,
       enabled, access_policy, traffic_limit, traffic_used, upload_used, download_used,
       traffic_reset_cycle, traffic_reset_day, last_reset_at,
       expire_at, template_id, remark, created_at, updated_at
FROM users
`

func (s *Store) loadNodesAndInbounds() ([]model.Node, map[int64][]model.Inbound, error) {
	nodes, err := s.ListNodes()
	if err != nil {
		return nil, nil, err
	}
	allInbounds, err := s.ListAllInbounds()
	if err != nil {
		return nil, nil, err
	}
	byNode := make(map[int64][]model.Inbound, len(nodes))
	for _, inb := range allInbounds {
		byNode[inb.NodeID] = append(byNode[inb.NodeID], inb)
	}
	return nodes, byNode, nil
}

func populateUserAccessSummary(u *model.User, nodes []model.Node, inboundsByNode map[int64][]model.Inbound) {
	compiled := u.AccessPolicy.Compile()
	nodeIDs := make([]int64, 0, len(nodes))
	inboundCount := 0
	for i := range nodes {
		n := &nodes[i]
		if !compiled.MatchNode(n) {
			continue
		}
		ins := inboundsByNode[n.ID]
		matchedInbounds := 0
		for j := range ins {
			if !ins[j].Enabled {
				continue
			}
			if compiled.MatchInbound(&ins[j]) {
				matchedInbounds++
			}
		}
		// Include matched node in NodeIDs if inbound_mode is all or at least one inbound matches,
		// or node has no enabled inbounds yet (so users still see newly assigned nodes before protocols are added).
		if u.AccessPolicy.InboundMode == model.AccessModeAll || matchedInbounds > 0 || len(ins) == 0 {
			nodeIDs = append(nodeIDs, n.ID)
		}
		inboundCount += matchedInbounds
	}
	u.NodeIDs = nodeIDs
	u.InboundCount = inboundCount
}

func (s *Store) ListUsersRaw() ([]model.User, error) {
	rows, err := s.rdb().Query(userSelectSQL + ` ORDER BY sort_order ASC, id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.User{}
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *u)
	}
	return out, rows.Err()
}

func (s *Store) ListUsers() ([]model.User, error) {
	out, err := s.ListUsersRaw()
	if err != nil {
		return nil, err
	}
	nodes, byNode, err := s.loadNodesAndInbounds()
	if err != nil {
		return nil, err
	}
	for i := range out {
		populateUserAccessSummary(&out[i], nodes, byNode)
	}
	return out, nil
}

func (s *Store) ReorderUsers(ids []int64) error {
	return s.reorderTable("users", ids)
}

func (s *Store) GetUserRaw(id int64) (*model.User, error) {
	return scanUser(s.rdb().QueryRow(userSelectSQL+` WHERE id = ?`, id))
}

func (s *Store) GetUser(id int64) (*model.User, error) {
	u, err := s.GetUserRaw(id)
	if err != nil {
		return nil, err
	}
	nodes, byNode, err := s.loadNodesAndInbounds()
	if err != nil {
		return nil, err
	}
	populateUserAccessSummary(u, nodes, byNode)
	return u, nil
}

func (s *Store) GetUserBySubTokenRaw(token string) (*model.User, error) {
	return scanUser(s.rdb().QueryRow(userSelectSQL+` WHERE sub_token = ?`, token))
}

func (s *Store) GetUserBySubToken(token string) (*model.User, error) {
	u, err := s.GetUserBySubTokenRaw(token)
	if err != nil {
		return nil, err
	}
	nodes, byNode, err := s.loadNodesAndInbounds()
	if err != nil {
		return nil, err
	}
	populateUserAccessSummary(u, nodes, byNode)
	return u, nil
}

func (s *Store) GetUserByIdentifier(ident string) (*model.User, error) {
	u, err := scanUser(s.rdb().QueryRow(userSelectSQL+` WHERE username = ? OR uuid = ? LIMIT 1`, ident, ident))
	if err != nil {
		return nil, err
	}
	return u, nil
}

// GetUsersByIdentifiers batch-loads users matching any username or UUID in idents.
// The returned map indexes each loaded user by both Username and UUID.
func (s *Store) GetUsersByIdentifiers(idents []string) (map[string]*model.User, error) {
	out := make(map[string]*model.User)
	if len(idents) == 0 {
		return out, nil
	}
	seen := make(map[string]struct{}, len(idents))
	unique := make([]string, 0, len(idents))
	for _, raw := range idents {
		if raw == "" {
			continue
		}
		if _, ok := seen[raw]; ok {
			continue
		}
		seen[raw] = struct{}{}
		unique = append(unique, raw)
	}
	if len(unique) == 0 {
		return out, nil
	}

	const chunkSize = 200
	queryChunk := func(chunk []string) error {
		placeholders := make([]string, len(chunk))
		args := make([]any, 0, len(chunk)*2)
		for i, v := range chunk {
			placeholders[i] = "?"
			args = append(args, v)
		}
		for _, v := range chunk {
			args = append(args, v)
		}
		ph := strings.Join(placeholders, ",")
		query := userSelectSQL + ` WHERE username IN (` + ph + `) OR uuid IN (` + ph + `)`
		rows, err := s.rdb().Query(query, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			u, scanErr := scanUser(rows)
			if scanErr != nil {
				return scanErr
			}
			if u.Username != "" {
				out[u.Username] = u
			}
			if u.UUID != "" {
				out[u.UUID] = u
			}
		}
		return rows.Err()
	}
	for start := 0; start < len(unique); start += chunkSize {
		end := min(start+chunkSize, len(unique))
		if err := queryChunk(unique[start:end]); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func (s *Store) ListUsersByNode(nodeID int64) ([]model.User, error) {
	node, err := s.GetNode(nodeID)
	if err != nil {
		return nil, err
	}
	rows, err := s.rdb().Query(userSelectSQL + ` ORDER BY id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.User{}
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		if u.AccessPolicy.Compile().MatchNode(node) {
			out = append(out, *u)
		}
	}
	return out, rows.Err()
}

func (s *Store) CreateUser(u *model.User) error {
	now := time.Now().UTC()
	if u.UUID == "" {
		u.UUID = crypto.NewUUID()
	}
	if u.Password == "" {
		u.Password = crypto.RandomToken(16)
	}
	if u.SSKey16 == "" {
		u.SSKey16 = crypto.RandomBase64(16)
	}
	if u.SSKey32 == "" {
		u.SSKey32 = crypto.RandomBase64(32)
	}
	if u.SudokuV2Key == "" {
		priv, _, err := crypto.GenerateSudokuV2KeyPair()
		if err != nil {
			return err
		}
		u.SudokuV2Key = priv
	}
	if u.SubToken == "" {
		u.SubToken = crypto.RandomToken(20)
	}
	u.AccessPolicy.Normalize()
	if err := u.AccessPolicy.Validate(); err != nil {
		return err
	}
	policyBytes, err := json.Marshal(u.AccessPolicy)
	if err != nil {
		return err
	}

	u.TrafficResetCycle = model.NormalizeUserResetCycle(u.TrafficResetCycle)
	if u.TrafficResetDay < 1 || u.TrafficResetDay > 31 {
		u.TrafficResetDay = 1
	}

	res, err := s.db.Exec(
		`INSERT INTO users(username, email, uuid, password, ss_key_16, ss_key_32, sudoku_v2_key, sub_token,
		 enabled, access_policy, traffic_limit, traffic_reset_cycle, traffic_reset_day, expire_at, template_id, remark, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		u.Username, u.Email, u.UUID, u.Password, u.SSKey16, u.SSKey32, u.SudokuV2Key, u.SubToken,
		boolToInt(u.Enabled), string(policyBytes), u.TrafficLimit, u.TrafficResetCycle, u.TrafficResetDay, u.ExpireAt, u.TemplateID, u.Remark, now, now,
	)
	if err != nil {
		return err
	}
	u.ID, _ = res.LastInsertId()
	u.CreatedAt = now
	u.UpdatedAt = now
	if nodes, byNode, err := s.loadNodesAndInbounds(); err == nil {
		populateUserAccessSummary(u, nodes, byNode)
	}
	return nil
}

func (s *Store) UpdateUser(u *model.User) ([]int64, error) {
	u.AccessPolicy.Normalize()
	if err := u.AccessPolicy.Validate(); err != nil {
		return nil, err
	}
	nodes, byNode, err := s.loadNodesAndInbounds()
	if err != nil {
		return nil, err
	}

	affected := map[int64]struct{}{}
	if prev, err := s.GetUserRaw(u.ID); err == nil {
		prevCompiled := prev.AccessPolicy.Compile()
		for i := range nodes {
			if prevCompiled.MatchNode(&nodes[i]) {
				affected[nodes[i].ID] = struct{}{}
			}
		}
	}

	policyBytes, err := json.Marshal(u.AccessPolicy)
	if err != nil {
		return nil, err
	}

	u.TrafficResetCycle = model.NormalizeUserResetCycle(u.TrafficResetCycle)
	if u.TrafficResetDay < 1 || u.TrafficResetDay > 31 {
		u.TrafficResetDay = 1
	}

	_, err = s.db.Exec(
		`UPDATE users SET username=?, email=?, enabled=?, access_policy=?, traffic_limit=?, traffic_reset_cycle=?, traffic_reset_day=?, expire_at=?, template_id=?, remark=?, updated_at=? WHERE id=?`,
		u.Username, u.Email, boolToInt(u.Enabled), string(policyBytes), u.TrafficLimit, u.TrafficResetCycle, u.TrafficResetDay, u.ExpireAt, u.TemplateID, u.Remark, time.Now().UTC(), u.ID,
	)
	if err != nil {
		return nil, err
	}

	curCompiled := u.AccessPolicy.Compile()
	for i := range nodes {
		if curCompiled.MatchNode(&nodes[i]) {
			affected[nodes[i].ID] = struct{}{}
		}
	}
	populateUserAccessSummary(u, nodes, byNode)

	out := make([]int64, 0, len(affected))
	for nid := range affected {
		out = append(out, nid)
	}
	return out, nil
}

func (s *Store) DeleteUser(id int64) ([]int64, error) {
	u, err := s.GetUserRaw(id)
	var nids []int64
	if err == nil && u != nil {
		compiled := u.AccessPolicy.Compile()
		if nodes, err := s.ListNodes(); err == nil {
			for i := range nodes {
				if compiled.MatchNode(&nodes[i]) {
					nids = append(nids, nodes[i].ID)
				}
			}
		}
	}
	_, err = s.db.Exec(`DELETE FROM users WHERE id = ?`, id)
	return nids, err
}

func (s *Store) ResetUserTraffic(id int64) error {
	now := time.Now().UTC()
	_, err := s.db.Exec(
		`UPDATE users SET traffic_used=0, upload_used=0, download_used=0, last_reset_at=?, updated_at=? WHERE id=?`,
		now, now, id,
	)
	return err
}

func (s *Store) RotateUserToken(id int64) (string, error) {
	tok := crypto.RandomToken(20)
	_, err := s.db.Exec(`UPDATE users SET sub_token=?, updated_at=? WHERE id=?`, tok, time.Now().UTC(), id)
	return tok, err
}

func (s *Store) AddUserTraffic(id, up, down int64) error {
	if up <= 0 && down <= 0 {
		return nil
	}
	_, err := s.db.Exec(
		`UPDATE users SET upload_used = upload_used + ?, download_used = download_used + ?, traffic_used = traffic_used + ?, updated_at = ? WHERE id = ?`,
		up, down, up+down, time.Now().UTC(), id,
	)
	return err
}
