package calendar

import (
	"encoding/json"
	"testing"

	"github.com/apv022/sol/sdk/go/crdt"
)

func TestRecoveryField(t *testing.T) {
	const feed = "cal.01234567"
	op := crdt.MapOp{Key: "c.owner", Value: json.RawMessage(`"person"`), Stamp: crdt.Stamp{Wall: 42, Device: "device"}}
	if owner, ok := RecoveryField(feed, op, 42); !ok || !owner {
		t.Fatal("owner marker")
	}
	if _, ok := RecoveryField(feed, op, 41); ok {
		t.Fatal("future stamp")
	}
	if _, ok := RecoveryField("other.01234567", op, 42); ok {
		t.Fatal("wrong feed")
	}
	for _, k := range []string{"g.abcdefghij", "i.01234567.0123456789ab", "r.01234567.0123456789ab", "e.0123456789ab.a.abcdefghij", "unknown"} {
		op.Key = k
		op.Delete = true
		op.Value = nil
		if _, ok := RecoveryField(feed, op, 42); ok {
			t.Errorf("accepted %s", k)
		}
	}
}
