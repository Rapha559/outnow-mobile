import { useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';

import { availabilityLabel, available, kindLabel, seatLabel, type Point, type Seat, type SeatingData } from '@/lib/buyer-seats';
import { nativeMoney } from '@/lib/international-market';
import { fitCamera, frameRect, MAX_ZOOM, moveCamera, touchFrame, viewFor, visibleRect, zoomAt } from '@/lib/seat-map-camera';
import { indexSeats } from '@/lib/seat-map-index';

type MapProps = {
  data: SeatingData;
  selected?: Seat[];
  onPick?: (seat: Seat) => void;
  preview?: boolean;
};

export function MapButton({ title, onPress, label, active = false, disabled = false }: {
  title: string; onPress: () => void; label?: string; active?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label || title}
    accessibilityState={{ disabled, selected: active }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.button, active && s.primary, (disabled || pressed) && s.dim]}>
    <Text style={s.buttonText}>{title}</Text>
  </Pressable>;
}

function colour(seat: Seat, selected: boolean, preview: boolean) {
  if (selected) return '#a598ff';
  if (!preview && !available(seat)) return seat.status === 'HELD' ? '#ffc573' : '#59677d';
  if (seat.kind === 'ACCESSIBLE' || seat.kind === 'COMPANION') return '#6bdafd';
  return preview ? '#a598ff' : '#4addbe';
}

// The surface owns the touches. Children are purely visual so local touch
// coordinates stay relative to the canvas, even when moving across seats.
export function SeatMap({ data, selected = [], onPick, preview = false }: MapProps) {
  const { seats, event } = data;
  const index = useMemo(() => indexSeats(seats), [seats]);
  const pitch = useMemo(() => new Map(index.sections.map(v => [v.name, v.spacing])), [index]);
  const bounds = { x: 0, y: 0, width: event.canvasWidth, height: event.canvasHeight };
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [camera, setCamera] = useState(() => fitCamera(bounds));
  const [list, setList] = useState(false);
  const [section, setSection] = useState('');
  const [focus, setFocus] = useState('');
  const gesture = useRef<ReturnType<typeof touchFrame>>(null);
  const tap = useRef<Point | null>(null);
  const picked = new Set(selected.map(seat => seat.id));
  const view = viewFor(bounds, size, camera);
  const visible = list ? [] : index.within(visibleRect(bounds, size, camera));
  const overview = visible.length > 420;
  const focused = seats.find(seat => seat.id === focus);
  const middle = { x: size.width / 2, y: size.height / 2 };
  const filtered = useMemo(() => section ? seats.filter(seat => seat.sectionName === section) : seats, [section, seats]);

  function zoom(factor: number, anchor = middle) {
    setCamera(current => zoomAt(bounds, size, current, current.zoom * factor, anchor));
  }

  function pick(seat: Seat) {
    setFocus(seat.id);
    if (!preview && available(seat)) onPick?.(seat);
  }

  function finish() {
    const point = tap.current;
    tap.current = gesture.current = null;
    if (!point) return;
    const seat = index.nearest({ x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale }, 20 / view.scale);
    if (overview || (seat && (pitch.get(seat.sectionName) ?? 12) * view.scale < 22 && camera.zoom < MAX_ZOOM)) {
      zoom(2.5, point);
    } else if (seat) pick(seat);
  }

  function move(e: GestureResponderEvent) {
    const current = touchFrame(e.nativeEvent.touches);
    const previous = gesture.current;
    if (!current) return;
    if (tap.current && current.fingers === 1 &&
        Math.hypot(current.point.x - tap.current.x, current.point.y - tap.current.y) < 6) return;
    tap.current = null;
    gesture.current = current;
    if (previous) setCamera(c => moveCamera(bounds, size, c, previous, current));
  }

  function description(seat: Seat) {
    const label = seatLabel(seat) + ' · ' + kindLabel(seat.kind);
    if (preview) return label;
    return label + ' · ' + (picked.has(seat.id) ? 'Selected' : availabilityLabel(seat)) +
      (available(seat) || picked.has(seat.id) ? ' · ' + nativeMoney(seat.price, event.pricingCurrency) : '');
  }

  return <View style={s.root}>
    <View style={s.toolbar}>
      <MapButton title={list ? 'Show map' : 'Seat list'} onPress={() => setList(!list)} />
      {!list && <>
        <MapButton title="−" label="Zoom out" disabled={camera.zoom <= 1} onPress={() => zoom(0.6)} />
        <MapButton title="+" label="Zoom in" disabled={camera.zoom >= MAX_ZOOM} onPress={() => zoom(1.7)} />
        <MapButton title="Fit" label="Fit venue" onPress={() => { setSection(''); setCamera(fitCamera(bounds)); }} />
      </>}
    </View>
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.toolbar}>
        {list && <MapButton title="All seats" active={!section} onPress={() => setSection('')} />}
        {index.sections.map(block => <MapButton key={block.name} active={section === block.name}
          title={block.name + ' · ' + (preview ? block.count : block.available + ' available')}
          onPress={() => { setSection(block.name); setCamera(frameRect(bounds, size, block.bounds)); }} />)}
      </ScrollView>
    </View>
    {list ? <FlatList style={s.list} key={section} data={filtered} keyExtractor={seat => seat.id}
      renderItem={({ item }) => <Pressable accessibilityRole="button"
        accessibilityState={{ selected: picked.has(item.id), disabled: !preview && !available(item) }}
        disabled={!preview && !available(item)} onPress={() => pick(item)}
        style={[s.item, picked.has(item.id) && s.primary]}>
        <Text style={s.text}>{description(item)}</Text>
      </Pressable>} /> :
    <View style={s.canvas} onLayout={e => {
      const { width, height } = e.nativeEvent.layout;
      setSize({ width, height });
    }} onStartShouldSetResponder={() => true}
      onResponderGrant={e => {
        const start = touchFrame(e.nativeEvent.touches);
        gesture.current = start;
        tap.current = start?.fingers === 1 ? start.point : null;
      }}
      onResponderStart={e => {
        if (e.nativeEvent.touches.length > 1) {
          tap.current = null;
          gesture.current = touchFrame(e.nativeEvent.touches);
        }
      }}
      onResponderMove={move} onResponderRelease={finish}
      onResponderTerminate={() => { gesture.current = tap.current = null; }}>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}>
        {event.objects?.map((o, i) => <View key={i} style={[s.object, o.kind === 'aisle' && s.aisle, {
          left: view.x + o.x * view.scale, top: view.y + o.y * view.scale,
          width: o.width * view.scale, height: o.height * view.scale, transform: [{ rotate: o.rotation + 'deg' }],
        }]}>
          {o.kind !== 'aisle' && o.width * view.scale > 35 && o.height * view.scale > 12 &&
            <Text numberOfLines={1} style={s.caption}>{o.kind.toUpperCase()}</Text>}
        </View>)}
        {overview ? index.sections.map(block => <View key={block.name} style={[s.object, {
          left: view.x + block.bounds.x * view.scale, top: view.y + block.bounds.y * view.scale,
          width: block.bounds.width * view.scale, height: block.bounds.height * view.scale,
        }]}><Text numberOfLines={1} style={s.caption}>{block.name}</Text></View>) :
          visible.map(seat => {
            const diameter = Math.max(3, Math.min(38, (pitch.get(seat.sectionName) ?? 12) * view.scale * 0.78));
            const chosen = picked.has(seat.id);
            return <View key={seat.id} style={[s.dot, {
              width: diameter, height: diameter, borderRadius: seat.kind === 'TABLE' ? 4 : diameter / 2,
              backgroundColor: colour(seat, chosen, preview), borderWidth: chosen ? 2 : 0,
              left: view.x + seat.x * view.scale - diameter / 2, top: view.y + seat.y * view.scale - diameter / 2,
            }]}>
              {diameter >= 17 && <Text numberOfLines={1} adjustsFontSizeToFit style={s.number}>
                {chosen ? '✓' : seat.kind === 'ACCESSIBLE' ? '♿' : seat.kind === 'COMPANION' ? 'C' : seat.seatNumber}
              </Text>}
            </View>;
          })}
      </View>
    </View>}
    {!list && <Text style={s.help}>{overview ? 'Tap to zoom into a section.' : preview
      ? 'Pinch to zoom, drag to move. Tap a seat for details.'
      : 'Pinch to zoom, drag to move. Tap to select or deselect.'}</Text>}
    {!preview && !list && <Text style={s.help}>
      <Text style={{ color: '#4addbe' }}>● Available   </Text><Text style={{ color: '#a598ff' }}>✓ Selected   </Text>
      <Text style={{ color: '#ffc573' }}>● Held   </Text>● Unavailable   <Text style={{ color: '#6bdafd' }}>● Accessible / companion</Text>
    </Text>}
    {!list && <Text accessibilityLiveRegion="polite" numberOfLines={2} style={[s.text, { minHeight: 38 }]}>
      {focused ? description(focused) : preview ? 'Choose a section above to see its seats up close.' : 'Open the seat list to compare prices.'}
    </Text>}
  </View>;
}

const s = StyleSheet.create({
  root: { flex: 1, gap: 8 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  button: { backgroundColor: '#202e47', borderRadius: 12, minWidth: 44, minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#f4f6ff', fontWeight: '700', fontSize: 14 },
  primary: { backgroundColor: '#5344d1' },
  dim: { opacity: 0.55 },
  text: { color: '#eff2ff', fontSize: 14, lineHeight: 19 },
  help: { color: '#b6c5de', fontSize: 12, lineHeight: 17 },
  list: { flex: 1 },
  item: { padding: 14, borderBottomWidth: 1, borderColor: '#283450' },
  canvas: { backgroundColor: '#080e1e', borderRadius: 16, borderWidth: 1, borderColor: '#263655', flex: 1, overflow: 'hidden' },
  dot: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderColor: '#fff', overflow: 'hidden' },
  number: { color: '#070e1e', fontWeight: '800', fontSize: 11 },
  caption: { color: '#edeaff', fontSize: 11, fontWeight: '700', textAlign: 'center' },
  object: { position: 'absolute', borderRadius: 6, justifyContent: 'center', backgroundColor: '#393970', overflow: 'hidden' },
  aisle: { backgroundColor: '#202e47' },
});
