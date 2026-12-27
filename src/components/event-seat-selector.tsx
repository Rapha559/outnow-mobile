import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MapButton, SeatMap } from '@/components/seat-map';
import { useAuth } from '@/context/auth-context';
import { API_BASE, apiRequest } from '@/lib/api';
import {
  available, companionWithoutAccess, emptyFilters, holdRequest, priceMinor, reviewSelection,
  seatLabel, secondsRemaining, type Seat, type SeatingData,
} from '@/lib/buyer-seats';
import { nativeMoney } from '@/lib/international-market';
import { seatGuide, type Preference, type SeatGuide, type Suggestion } from '@/lib/seat-suggestions';

export type SeatingSeat = Seat;
export type SelectedSeat = {
  id: string;
  ticketTypeId: string;
  ticketTypeName: string;
  price: number;
  label: string;
};

export type SeatSelectionState = {
  requiresSeats: boolean;
  holdId: string | null;
  holdToken: string | null;
  expiresAt: string | null;
  selectedSeatIds: string[];
  selectedSeatLabels: string[];
  selectedSeats: SelectedSeat[];
};

type HoldResponse = {
  success: true;
  holdId: string;
  holdToken: string;
  expiresAt: string;
  seatCount: number;
};

type Props = {
  eventId: string;
  sessionToken: string | null;
  onSeatingChange?: (seats: SeatingSeat[]) => void;
  onStateChange: (state: SeatSelectionState) => void;
};

const EMPTY_STATE: SeatSelectionState = {
  requiresSeats: false,
  holdId: null,
  holdToken: null,
  expiresAt: null,
  selectedSeatIds: [],
  selectedSeatLabels: [],
  selectedSeats: [],
};

type Choice = { seats: Seat[]; message?: string };
const empty: Choice = { seats: [] };
const changed: Choice = { seats: [], message: 'Prices or availability changed. Please choose your seats again.' };

function subtotal(seats: Seat[], currency: string) {
  return nativeMoney(seats.reduce((sum, seat) => sum + priceMinor(seat.price)!, 0) / 100, currency);
}

function groupLabel(seats: Seat[]) {
  const [first] = seats;
  return [first.sectionName, first.rowLabel && 'Row ' + first.rowLabel,
    (seats.length > 1 ? 'Seats ' : 'Seat ') + seats.map(s => s.seatNumber).join(', ')].filter(Boolean).join(' · ');
}

function GroupFinder({ guide, currency, choose }: {
  guide: SeatGuide; currency: string; choose: (option: Suggestion) => void;
}) {
  const [count, setCount] = useState(2);
  const [preference, setPreference] = useState<Preference>('best');
  const options = useMemo(() => guide.suggest(count, preference, emptyFilters), [count, preference, guide]);
  return <View style={styles.panel}>
    <View style={styles.row}>
      <Text style={styles.label}>Seats together</Text>
      <MapButton title="−" label="Fewer seats" disabled={count <= 1} onPress={() => setCount(n => n - 1)} />
      <Text accessibilityLiveRegion="polite" style={styles.label}>{count}</Text>
      <MapButton title="+" label="More seats" disabled={count >= 20} onPress={() => setCount(n => n + 1)} />
    </View>
    <View style={styles.row}>
      <MapButton title="Best available" active={preference === 'best'} onPress={() => setPreference('best')} />
      <MapButton title="Lowest price" active={preference === 'price'} onPress={() => setPreference('price')} />
    </View>
    <Text style={styles.muted}>Standard seats in one row. We favour options without single-seat gaps. Totals exclude booking fees.</Text>
    {options.length === 0 && <Text style={styles.label}>No matching group. Try fewer seats or choose on the map.</Text>}
    {options.map(option => <Pressable key={option.seats.map(s => s.id).join(',')} accessibilityRole="button"
      style={styles.option} onPress={() => choose(option)}>
      <Text style={styles.label}>{groupLabel(option.seats)}</Text>
      <Text style={styles.muted}>{option.seats[0].ticketTypeName} · {subtotal(option.seats, currency)} total</Text>
      <Text style={styles.link}>Select {option.seats.length === 1 ? 'this seat' : 'this group'} ›</Text>
    </Pressable>)}
  </View>;
}

export default function EventSeatSelector(props: Props) {
  const { user } = useAuth();
  return <Selector key={JSON.stringify([props.eventId, user?.id, !!props.sessionToken])} {...props} />;
}

function Selector({ eventId, sessionToken, onSeatingChange, onStateChange }: Props) {
  const [data, setData] = useState<SeatingData>();
  const [choice, setChoice] = useState<Choice>(empty);
  const [hold, setHold] = useState<HoldResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [offline, setOffline] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [map, setMap] = useState(false);
  const [groups, setGroups] = useState(false);
  const mutating = useRef(false);
  const selected = choice.seats;
  const guide = useMemo(() => data && seatGuide(data), [data]);
  const advice = useMemo(() => !hold && guide?.advice(selected), [guide, selected, hold]);

  // Never apply a response that started before an explicit hold or release.
  // A held selection is a receipt from the hold API until release or expiry.
  useEffect(() => {
    if (hold || busy) return;
    let disposed = false;
    let loading = false;
    let etag = '';
    let controller: AbortController | undefined;
    const current = () => !disposed && !mutating.current;
    async function load() {
      if (loading) return;
      loading = true;
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 12000);
      try {
        const headers: Record<string, string> = { accept: 'application/json' };
        if (sessionToken) headers.authorization = 'Bearer ' + sessionToken;
        if (etag) headers['If-None-Match'] = etag;
        const response = await fetch(API_BASE + '/api/events/' + encodeURIComponent(eventId) + '/seating',
          { headers, signal: controller.signal });
        if (!current()) return;
        if (response.status === 304 && etag) { setOffline(''); return; }
        if (!response.ok) throw new Error();
        const next: SeatingData & { success: boolean } = await response.json();
        if (!current()) return;
        if (!next.success || next.event?.id !== eventId || !Array.isArray(next.seats)) throw new Error();
        etag = response.headers.get('etag') || '';
        setChoice(previous => {
          if (!previous.seats.length) return previous;
          const reviewed = reviewSelection(previous.seats, next.seats);
          return reviewed.length ? { seats: reviewed } : changed;
        });
        setData(next);
        onSeatingChange?.(next.seats);
        setOffline('');
      } catch {
        if (current()) setOffline('Could not verify seat availability. Refresh to try again.');
      } finally {
        clearTimeout(timeout);
        loading = false;
      }
    }
    void load();
    const interval = setInterval(() => void load(), 15000);
    return () => { disposed = true; clearInterval(interval); controller?.abort(); };
  }, [eventId, sessionToken, refresh, onSeatingChange, hold, busy]);

  useEffect(() => {
    if (!hold) return;
    const expiresAt = hold.expiresAt;
    function update() {
      const left = secondsRemaining(expiresAt, Date.now());
      setSeconds(left);
      if (!left) {
        setHold(null);
        setChoice({ seats: [], message: 'Your hold expired. Choose your seats again.' });
        setOffline('Refreshing seat availability…');
      }
    }
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [hold]);

  useEffect(() => {
    const selectedSeats = selected.map(seat => ({
      id: seat.id, ticketTypeId: seat.ticketTypeId!, ticketTypeName: seat.ticketTypeName || 'Reserved seat',
      price: seat.price, label: seatLabel(seat),
    }));
    onStateChange(selected.length ? {
      requiresSeats: true, holdId: hold?.holdId ?? null, holdToken: hold?.holdToken ?? null,
      expiresAt: hold?.expiresAt ?? null, selectedSeatIds: selected.map(seat => seat.id),
      selectedSeatLabels: selectedSeats.map(seat => seat.label), selectedSeats,
    } : EMPTY_STATE);
  }, [hold, onStateChange, selected]);

  function toggle(seat: Seat) {
    if (hold || busy || offline || !data || !available(seat)) return;
    setChoice(previous => {
      const without = previous.seats.filter(s => s.id !== seat.id);
      if (without.length !== previous.seats.length) return { seats: without };
      const next = reviewSelection([...without, seat], data.seats);
      if (!next.length) return { seats: without, message: 'This exceeds the available seats or ticket limit for one order.' };
      return { seats: next };
    });
  }

  function choose(option: Suggestion) {
    if (hold || busy || offline) return;
    const seats = guide?.resolve(option);
    setChoice(seats ? { seats } : changed);
    setGroups(false);
  }

  const holdPath = '/api/mobile/events/' + encodeURIComponent(eventId) + '/seating/hold';
  async function reserve() {
    if (hold || mutating.current || offline || !data || !selected.length) return;
    if (!sessionToken) { setChoice({ seats: selected, message: 'Sign in before reserving seats.' }); return; }
    const reviewed = reviewSelection(selected, data.seats);
    if (!reviewed.length) { setChoice(changed); return; }
    mutating.current = true;
    setBusy(true);
    try {
      const result = await apiRequest<HoldResponse>(holdPath, {
        method: 'POST', body: JSON.stringify(holdRequest(reviewed)),
      }, sessionToken);
      const left = secondsRemaining(result.expiresAt, Date.now());
      if (!left || !result.holdToken || !result.holdId || result.seatCount !== reviewed.length) throw new Error();
      setSeconds(left);
      setChoice({ seats: reviewed });
      setHold(result);
    } catch {
      setChoice({ seats: [], message: 'Unable to confirm the hold. Check availability and try again.' });
      setOffline('Refreshing seat availability…');
    } finally {
      mutating.current = false;
      setBusy(false);
      setRefresh(n => n + 1);
    }
  }

  async function release() {
    if (!hold || !sessionToken || mutating.current) return;
    mutating.current = true;
    setBusy(true);
    // Disable checkout with this token as soon as the buyer requests release.
    setHold(null);
    setChoice(empty);
    setOffline('Refreshing seat availability…');
    try {
      await apiRequest(holdPath, { method: 'DELETE',
        body: JSON.stringify({ holdId: hold.holdId, holdToken: hold.holdToken }) }, sessionToken);
    } catch {
      setChoice({ seats: [], message: 'Release unconfirmed. These seats may stay held until the timer expires.' });
    } finally {
      mutating.current = false;
      setBusy(false);
    }
  }

  if (!data || !guide || !data.seats.length) return <View style={styles.card}>
    {!data && !offline && <ActivityIndicator color="#a598ff" />}
    <Text style={styles.muted}>{offline || (data ? 'No seats listed yet.' : 'Loading seat map…')}</Text>
    {(!!offline || !!data) && <MapButton title="Refresh" onPress={() => setRefresh(n => n + 1)} />}
  </View>;

  const currency = data.event.pricingCurrency;
  const companion = companionWithoutAccess(selected);
  const alternative = advice && advice.alternative;
  const summary = selected.length + (selected.length === 1 ? ' seat' : ' seats') + ' · ' + subtotal(selected, currency) + ' before fees';
  const notice = offline || choice.message || (companion && 'Choose an accessible seat in ' + companion.sectionName + ' with this companion seat.');
  const timer = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  return <View style={styles.card}>
    <View style={styles.row}>
      <Text style={styles.title}>{hold ? 'Held for ' + timer : 'Reserved seating'}</Text>
      {!hold && <MapButton title="Refresh" disabled={busy} onPress={() => setRefresh(n => n + 1)} />}
    </View>
    {!hold && <>
      <Text style={styles.muted}>Pick seats on the map or find a group together. Seats are only held once you reserve them.</Text>
      <MapButton title="Open seat map" active disabled={busy} onPress={() => setMap(true)} />
      <MapButton title={groups ? 'Hide suggestions' : 'Find seats together'} active={groups} disabled={!!offline || busy}
        onPress={() => setGroups(!groups)} />
      {groups && !offline && <GroupFinder guide={guide} currency={currency} choose={choose} />}
    </>}
    {!!selected.length && <View style={styles.panel}>
      <Text style={styles.label}>{summary}</Text>
      {selected.map(seat => <Text style={styles.muted} key={seat.id}>{seatLabel(seat)} · {nativeMoney(seat.price, currency)}</Text>)}
    </View>}
    {advice && <Text style={styles.warning}>This choice leaves {advice.singles.length === 1 ? 'one isolated seat' : 'single-seat gaps'}. You can keep your choice.</Text>}
    {alternative && <MapButton disabled={busy || !!offline} title={'Same price, no gap · ' + groupLabel(alternative.seats)} onPress={() => choose(alternative)} />}
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.warning}>{notice}</Text>}
    {hold ? <MapButton title="Release seats" disabled={busy} onPress={() => void release()} /> :
      !!selected.length && <>
        <MapButton active title={busy ? 'Reserving…' : 'Reserve for 10 minutes'} disabled={busy || !!offline || !!companion} onPress={() => void reserve()} />
        <MapButton title="Clear selection" disabled={busy} onPress={() => setChoice(empty)} />
      </>}
    {map && <Modal animationType="slide" onRequestClose={() => setMap(false)}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.row}><Text style={styles.title}>Seat map</Text><MapButton title="Done" active onPress={() => setMap(false)} /></View>
        <SeatMap data={data} selected={selected} onPick={toggle} />
        {!!notice && <Text accessibilityLiveRegion="polite" style={styles.warning}>{notice}</Text>}
        <Text style={styles.label}>{summary}</Text>
      </SafeAreaView>
    </Modal>}
  </View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#0e1629', borderColor: '#253252', borderWidth: 1, borderRadius: 20, padding: 16, gap: 12, marginVertical: 12 },
  screen: { flex: 1, backgroundColor: '#090f1d', padding: 16, gap: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  title: { color: '#f4f7ff', fontSize: 20, fontWeight: '800' },
  label: { color: '#f2f5ff', fontSize: 15, fontWeight: '700' },
  muted: { color: '#bdcbe1', fontSize: 14, lineHeight: 20 },
  panel: { gap: 10 },
  option: { backgroundColor: '#1d2944', padding: 14, borderRadius: 14, gap: 6 },
  link: { color: '#c1baff', fontWeight: '700' },
  warning: { color: '#ffcd82', lineHeight: 20 },
});
