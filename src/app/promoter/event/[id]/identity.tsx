import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth-context';
import { API_BASE, apiRequest } from '@/lib/api';
import { privateMediaSource } from '@/lib/private-media-source';
import {contentReviewStatusMessage,type ContentReviewStatus} from '@/lib/content-review-status';
import { pickAndUploadHeadlinerImage } from '@/lib/event-image-upload';

type IdentityData = {
  success: true;
  organiserName: string;
  headlinerName: string;
  headlinerImageUrl: string;
  message?: string;
  moderation?: ContentReviewStatus|null;
};

export default function EventIdentityScreen() {
  const dark = useColorScheme() === 'dark';
  const styles = useMemo(() => createStyles(dark), [dark]);
  const params = useLocalSearchParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const { sessionToken } = useAuth();
  const [organiserName, setOrganiserName] = useState('');
  const [headlinerName, setHeadlinerName] = useState('');
  const [headlinerImageUrl, setHeadlinerImageUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [moderation,setModeration]=useState<ContentReviewStatus|null>(null);

  const load = useCallback(async () => {
    if (!id || !sessionToken) return;
    try {
      setLoading(true);
      setError('');
      const data = await apiRequest<IdentityData>(`/api/mobile/promoter/events/${id}/headliner`, {}, sessionToken);
      setModeration(data.moderation||null);
      setOrganiserName(data.organiserName || '');
      setHeadlinerName(data.headlinerName || '');
      setHeadlinerImageUrl(data.headlinerImageUrl || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load organiser and headliner.');
    } finally {
      setLoading(false);
    }
  }, [id, sessionToken]);

  useEffect(() => { void load(); }, [load]);

  async function choosePhoto() {
    if (!sessionToken) return;
    try {
      setUploading(true);
      setError('');
      setMessage('');
      const uploaded = await pickAndUploadHeadlinerImage(sessionToken);
      if (uploaded) {
        setHeadlinerImageUrl(uploaded.url);
        setMessage('Photo uploaded. Save changes to submit them.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload headliner photo.');
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    if (!id || !sessionToken) return;
    try {
      setSaving(true);
      setError('');
      setMessage('');
      const data = await apiRequest<IdentityData>(
        `/api/mobile/promoter/events/${id}/headliner`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            organiserName,
            headlinerName,
            headlinerImageUrl: headlinerImageUrl || null,
          }),
        },
        sessionToken,
      );
      setModeration(data.moderation||null);
      setOrganiserName(data.organiserName || '');
      setHeadlinerName(data.headlinerName || '');
      setHeadlinerImageUrl(data.headlinerImageUrl || '');
      setMessage(data.message || 'Event identity updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save organiser and headliner.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <View style={styles.screen}><SafeAreaView style={styles.center}><ActivityIndicator size="large" color={dark ? "#c4b5fd" : "#7c3aed"} /></SafeAreaView></View>;
  }

  return (
    <View style={styles.screen}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.top}>
          <Pressable style={styles.circle} onPress={() => router.back()}><Text style={styles.back}>‹</Text></Pressable>
          <Text style={styles.topTitle}>Organiser & Headliner</Text>
          <View style={{ width: 40 }} />
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {!!moderation&&<Text accessibilityLiveRegion="polite" style={styles.copy}>{contentReviewStatusMessage(moderation)}</Text>}
          <Text style={styles.eyebrow}>PUBLIC EVENT IDENTITY</Text>
          <Text style={styles.title}>Who is behind the event?</Text>
          <Text style={styles.copy}>Changes to published event details require moderation. Your approved details remain visible until approval.</Text>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Organiser</Text>
            <Text style={styles.label}>Organiser name</Text>
            <TextInput value={organiserName} onChangeText={setOrganiserName} maxLength={160} placeholder="e.g. OutNow Events Ltd" placeholderTextColor={dark ? "#a99bbd" : "#9ca3af"} style={styles.input} />
            <Text style={styles.helper}>If left blank, your promoter business name is used.</Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Headliner</Text>
            <Text style={styles.label}>Headliner name</Text>
            <TextInput value={headlinerName} onChangeText={setHeadlinerName} maxLength={160} placeholder="e.g. Burna Boy" placeholderTextColor={dark ? "#a99bbd" : "#9ca3af"} style={styles.input} />
            <View style={styles.photoRow}>
              {headlinerImageUrl ? (
                <Image source={privateMediaSource(headlinerImageUrl,sessionToken,API_BASE)} cachePolicy="none" style={styles.photo} contentFit="cover" />
              ) : (
                <View style={styles.photoFallback}><Text style={styles.initial}>{headlinerName.trim().charAt(0).toUpperCase() || 'H'}</Text></View>
              )}
              <View style={styles.photoActions}>
                <Pressable disabled={uploading || saving} style={styles.outlineButton} onPress={() => void choosePhoto()}>
                  {uploading ? <ActivityIndicator color={dark ? "#c4b5fd" : "#7c3aed"} /> : <Text style={styles.outlineText}>{headlinerImageUrl ? 'Replace photo' : 'Choose photo'}</Text>}
                </Pressable>
                {!!headlinerImageUrl && <Pressable disabled={saving} onPress={() => { setHeadlinerImageUrl(''); setMessage('Photo removed. Save changes to submit them.'); }}><Text style={styles.remove}>Remove photo</Text></Pressable>}
              </View>
            </View>
          </View>

          {!!error && <Text style={styles.error}>{error}</Text>}
          {!!message && <Text style={styles.success}>{message}</Text>}
          <Pressable disabled={saving || uploading} style={[styles.primary, (saving || uploading) && styles.disabled]} onPress={() => void save()}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Save organiser & headliner</Text>}
          </Pressable>
          <View style={{ height: 40 }} />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function createStyles(dark: boolean) {
  const colors = dark ? {
    background: '#120e1b', card: '#1c1628', surface: '#251d33',
    border: '#463755', text: '#f8f5ff', muted: '#c4b8d0', label: '#e7def1',
    accent: '#c4b5fd', softAccent: '#30223f', softBorder: '#614688',
    danger: '#fda4af', success: '#86efac', button: '#7c3aed',
  } : {
    background: '#ffffff', card: '#ffffff', surface: '#f9fafb',
    border: '#e5e7eb', text: '#111827', muted: '#6b7280', label: '#374151',
    accent: '#7c3aed', softAccent: '#f3efff', softBorder: '#ddd6fe',
    danger: '#dc2626', success: '#15803d', button: '#7c3aed',
  };
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    safe: { flex: 1 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    content: { paddingHorizontal: 18 },
    top: { height: 58, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    circle: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
    back: { fontSize: 34, lineHeight: 36, marginTop: -3, color: colors.text },
    topTitle: { color: colors.text, fontWeight: '900' },
    eyebrow: { color: colors.accent, fontSize: 11, fontWeight: '900', letterSpacing: 1.6, marginTop: 12 },
    title: { color: colors.text, fontSize: 30, lineHeight: 36, fontWeight: '900', marginTop: 8 },
    copy: { color: colors.muted, fontSize: 13, lineHeight: 20, marginTop: 8 },
    section: { marginTop: 22, borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 16, backgroundColor: colors.card },
    sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '900', marginBottom: 12 },
    label: { color: colors.label, fontSize: 12, fontWeight: '800', marginBottom: 7 },
    input: { height: 50, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: 14, color: colors.text, fontSize: 15 },
    helper: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 8 },
    photoRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 16 },
    photo: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.surface },
    photoFallback: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.softAccent, borderWidth: 1, borderColor: colors.softBorder, alignItems: 'center', justifyContent: 'center' },
    initial: { color: colors.accent, fontSize: 32, fontWeight: '900' },
    photoActions: { flex: 1, gap: 10 },
    outlineButton: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.softAccent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
    outlineText: { color: colors.accent, fontWeight: '900', textAlign: 'center' },
    remove: { color: colors.danger, fontSize: 12, fontWeight: '800' },
    error: { color: colors.danger, fontSize: 13, lineHeight: 19, marginTop: 18 },
    success: { color: colors.success, fontSize: 13, lineHeight: 19, marginTop: 18 },
    primary: { height: 54, borderRadius: 16, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center', marginTop: 22 },
    primaryText: { color: '#fff', fontWeight: '900' },
    disabled: { opacity: 0.5 },
  });
}
