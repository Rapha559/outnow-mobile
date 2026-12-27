import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MapButton, SeatMap } from '@/components/seat-map';
import { apiRequest } from '@/lib/api';
import type { MapObject, Seat, SeatingData } from '@/lib/buyer-seats';
import { searchTemplates, type SeatingTemplate } from '@/lib/seating-templates';

type Preview = {
  canvasWidth: number;
  canvasHeight: number;
  objects: MapObject[];
  seats: Pick<Seat, 'x' | 'y' | 'sectionName' | 'kind' | 'rowLabel' | 'seatNumber'>[];
};
type Props = {
  templates: SeatingTemplate[];
  token: string;
  onClose: () => void;
  onSelect: (id: string) => void;
  newEvent?: boolean;
};

function Layout({ template, token, onSelect, newEvent }: Pick<Props, 'token' | 'onSelect' | 'newEvent'> & {
  template: SeatingTemplate;
}) {
  const [data, setData] = useState<SeatingData>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let ignore = false;
    apiRequest<Preview>('/api/mobile/promoter/seating-templates/' + encodeURIComponent(template.id), {}, token)
      .then(layout => {
        if (ignore) return;
        // A saved layout is never live inventory. Local IDs exist solely for rendering.
        setData({
          event: { id: template.id, pricingCurrency: 'GBP', canvasWidth: layout.canvasWidth,
            canvasHeight: layout.canvasHeight, objects: layout.objects },
          seats: layout.seats.map((seat, i) => ({
            ...seat, id: String(i), price: 0, status: 'BLOCKED', ticketTypeId: null, ticketTypeName: null,
          })),
        });
      })
      .catch(() => { if (!ignore) setError('Preview unavailable. Check your connection or reopen the library.'); });
    return () => { ignore = true; };
  }, [template.id, token, attempt]);

  if (error) return <View style={s.panel}><Text style={s.detail}>{error}</Text>
    <MapButton title="Try again" onPress={() => { setError(''); setAttempt(a => a + 1); }} /></View>;
  if (!data) return <ActivityIndicator color="#a598ff" />;
  if (!data.seats.length) return <Text style={s.detail}>This layout has no seats. Finish it on the website first.</Text>;
  return <>
    <Text style={s.detail}>Layout preview · {data.seats.length} seats · No live availability</Text>
    <SeatMap preview data={data} />
    <MapButton active title={newEvent ? 'Use for new event' : 'Use this template'} onPress={() => onSelect(template.id)} />
  </>;
}

export default function SeatingTemplateLibrary({ templates, token, onClose, onSelect, newEvent }: Props) {
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<SeatingTemplate>();
  const results = searchTemplates(templates, query);
  return <SafeAreaView style={s.screen}>
    <View style={s.row}>
      <Text accessibilityRole="header" numberOfLines={2} style={s.title}>{preview?.name || 'Seating templates'}</Text>
      <MapButton title={preview ? 'Back' : 'Close'} onPress={preview ? () => setPreview(undefined) : onClose} />
    </View>
    {preview ? <Layout key={preview.id} template={preview} token={token} onSelect={onSelect} newEvent={newEvent} /> :
      <>
        <Text style={s.detail}>Preview a layout saved on the OutNow website. Choose one to use in your event draft.</Text>
        <TextInput accessibilityLabel="Search seating templates" value={query} onChangeText={setQuery}
          placeholder="Search by layout, venue or city" placeholderTextColor="#a9b9d3" autoCorrect={false} style={s.search} />
        <FlatList data={results} keyboardShouldPersistTaps="handled" keyExtractor={item => item.id}
          ListEmptyComponent={<Text style={s.detail}>{templates.length ? 'No matching templates.' : 'No layouts yet. Save one on the website to see it here.'}</Text>}
          renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => setPreview(item)} style={s.panel}>
            <Text style={s.name}>{item.name}</Text>
            {!!(item.venueName || item.city) && <Text style={s.detail}>{[item.venueName, item.city].filter(Boolean).join(' · ')}</Text>}
            <View style={s.row}>
              <Text style={[s.detail, s.flex]}>{item.sectionCount} {item.sectionCount === 1 ? 'section' : 'sections'} · {item.seatCount} seats</Text>
              <Text style={s.link}>Preview ›</Text>
            </View>
          </Pressable>} />
      </>}
  </SafeAreaView>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#090f1d', padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontWeight: '800', color: '#f7faff', flex: 1, fontSize: 23 },
  panel: { backgroundColor: '#151f34', padding: 16, borderRadius: 16, gap: 8, marginBottom: 12, borderWidth: 1, borderColor: '#2d3853' },
  name: { fontWeight: '700', color: '#f7faff', fontSize: 17 },
  detail: { fontSize: 14, color: '#c1cde0', lineHeight: 20 },
  flex: { flex: 1 },
  search: { borderRadius: 12, backgroundColor: '#141f36', color: '#fff', fontSize: 16, padding: 14 },
  link: { color: '#bbb4ff', fontWeight: '700', fontSize: 14 },
});
