package main

import (
	"cmp"
	"context"
	"slices"
	"sync"
	"time"
)

// Where a compile ran, as the X-Compile-Placement header reports it.
type placement struct {
	Container string  `json:"container"`
	Outcome   string  `json:"outcome"`
	WaitMs    float64 `json:"waitMs"`
}

const (
	// The slot already held this affinity's sources and cache.
	outcomeAffinity = "affinity"
	// The slot was empty or held another affinity, which it now forgets.
	outcomeSpare = "spare"
)

type grant struct {
	slot    *slot
	outcome string
}

type ticket struct {
	affinity string
	priority int
	seq      uint64
	granted  chan grant
}

var errSaturated = &httpError{status: 503, message: "Too many compiles are waiting", code: "saturated"}

// scheduler hands slots to compiles. A free slot goes to the waiting compile
// with the highest priority, then the oldest. A compile prefers the slot that
// holds its affinity, then an empty one, then the one used longest ago.
type scheduler struct {
	mu sync.Mutex
	// Signalled whenever a slot is released.
	released  sync.Cond
	slots     []*slot
	waiting   []*ticket
	maxQueued int
	seq       uint64
}

func newScheduler(slots []*slot, maxQueued int) *scheduler {
	s := &scheduler{slots: slots, maxQueued: maxQueued}
	s.released.L = &s.mu
	return s
}

func (s *scheduler) acquire(ctx context.Context, affinity string, priority int) (*slot, string, error) {
	// A compile waits only while every slot is busy.
	s.mu.Lock()
	if found, outcome := s.pick(affinity); found != nil {
		s.take(found, affinity)
		s.mu.Unlock()
		return found, outcome, nil
	}
	if len(s.waiting) >= s.maxQueued {
		s.mu.Unlock()
		return nil, "", errSaturated
	}
	s.seq++
	t := &ticket{affinity: affinity, priority: priority, seq: s.seq, granted: make(chan grant, 1)}
	s.waiting = append(s.waiting, t)
	s.mu.Unlock()
	select {
	case g := <-t.granted:
		return g.slot, g.outcome, nil
	case <-ctx.Done():
		s.mu.Lock()
		waiting := slices.Contains(s.waiting, t)
		s.waiting = slices.DeleteFunc(s.waiting, func(other *ticket) bool { return other == t })
		s.mu.Unlock()
		if !waiting {
			s.release((<-t.granted).slot, true)
		}
		return nil, "", ctx.Err()
	}
}

func (s *scheduler) release(freed *slot, keepOwner bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	freed.busy, freed.used = false, time.Now()
	if !keepOwner {
		freed.owner = ""
	}
	defer s.released.Broadcast()
	for len(s.waiting) > 0 {
		next := slices.MinFunc(s.waiting, func(a, b *ticket) int {
			return cmp.Or(cmp.Compare(b.priority, a.priority), cmp.Compare(a.seq, b.seq))
		})
		found, outcome := s.pick(next.affinity)
		if found == nil {
			return
		}
		s.take(found, next.affinity)
		s.waiting = slices.DeleteFunc(s.waiting, func(other *ticket) bool { return other == next })
		next.granted <- grant{found, outcome}
	}
}

// waitIdle returns once no compile holds a slot.
func (s *scheduler) waitIdle() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for slices.ContainsFunc(s.slots, func(candidate *slot) bool { return candidate.busy }) {
		s.released.Wait()
	}
}

// holds reports whether a slot still keeps an affinity's sources.
func (s *scheduler) holds(index int, affinity string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return index >= 0 && index < len(s.slots) && s.slots[index].owner == affinity
}

func (s *scheduler) queued() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.waiting)
}

func (s *scheduler) pick(affinity string) (*slot, string) {
	var spare *slot
	for _, candidate := range s.slots {
		if candidate.busy {
			continue
		}
		if candidate.owner == affinity {
			return candidate, outcomeAffinity
		}
		if spare == nil || spare.owner != "" && (candidate.owner == "" || candidate.used.Before(spare.used)) {
			spare = candidate
		}
	}
	if spare == nil {
		return nil, ""
	}
	return spare, outcomeSpare
}

func (s *scheduler) take(taken *slot, affinity string) {
	taken.busy, taken.owner = true, affinity
}

// tryAcquireForPrewarm claims a slot without queuing or evicting another
// project's warm slot. Returns false if the project is already busy or no
// empty slot is free.
func (s *scheduler) tryAcquireForPrewarm(affinity string) (*slot, string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var empty *slot
	for _, candidate := range s.slots {
		if candidate.owner == affinity {
			if candidate.busy {
				return nil, "", false
			}
			s.take(candidate, affinity)
			return candidate, outcomeAffinity, true
		}
		if !candidate.busy && candidate.owner == "" && empty == nil {
			empty = candidate
		}
	}
	if empty == nil {
		return nil, "", false
	}
	s.take(empty, affinity)
	return empty, outcomeSpare, true
}
