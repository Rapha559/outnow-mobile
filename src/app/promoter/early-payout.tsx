import { router, useFocusEffect } from 'expo-router';
import { File as ExpoFile } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, Pressable, RefreshControl, ScrollView, StyleSheet,
  Text, TextInput, View, useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth-context';
import { API_BASE, apiRequest, ApiRequestError } from '@/lib/api';
import { agreementConsentKey, applicationTermsAccepted, currentApplicationTerms, earlyPayoutTracking, type ApplicationTerms } from '@/lib/early-payout-tracking';

type EarlyPayoutCapacity = { tier: string; tierPercent: number; maxPercent: number; eligibleNet: number; committed: number; standardRemaining: number; absoluteRemaining: number; blocked: boolean; message: string | null };

type EventOption = { id: string; title: string; venue: string; date: string; earlyPayout: EarlyPayoutCapacity };
type Check = { key: string; label: string; done: boolean; status: string; note: string | null };
type DocumentMeta = { id: string; category: string; filename: string; sizeBytes: number };
const EVIDENCE_TYPES = [
  { category: 'VENUE_BOOKING', label: 'Venue booking agreement or receipt' },
  { category: 'PERFORMER_CONTRACTS', label: 'Performer / organiser contract' },
  { category: 'BUSINESS_DETAILS', label: 'Business verification document' },
] as const;
type EvidenceCategory = typeof EVIDENCE_TYPES[number]['category'];
type RecoveryEntry = { id: string; kind: string; amount: number; reference: string; createdAt: string };
type FundingAgreement = {
  signed: boolean; version: string; text: string; amount: number; documentHash?: string;
  signedAt: string | null; signerName: string | null; administrativelyClearedAt: string | null;
};
type Application = {
  documents: DocumentMeta[];
  promoterStatus?: { code: string; title: string; message: string; realMoneyTransferred: boolean };
  id: string; eventId: string; eventTitle: string; amount: number; purpose: string;
  approvedAmount?: number | null; fundedAmount?: number; totalRecovered?: number; outstandingAmount?: number;
  status: string; createdAt: string; reviewNotes: string | null;
  checks: Check[]; checksComplete: boolean;
  transferStatus?: string; isFrozen?: boolean;
  fundingReadiness?: { status: string; amount: number } | null;
  fundingBatch?: { status: string; amount: number; sourceCount: number; reconciledSources: number;
    pendingAllocation: number; hasRecordedStripeTransfer: boolean } | null;
  fundingAgreement?: FundingAgreement | null;
  recoveryEntries?: RecoveryEntry[];
};
type EarlyPayoutResponse = {
  success: true;
  events: EventOption[];
  applications: Application[];
  termsVersion?: string;
  terms?: { heading: string; body: string }[];
  ownerLiveFundingAvailable?: boolean;
};

function formatMoney(value: number) {
  return Number.isFinite(value) ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(value) : 'Not available';
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  }).format(new Date(value));
}

export default function PromoterEarlyPayoutScreen() {
  const dark = useColorScheme() === 'dark';
  const styles = dark ? darkStyles : lightStyles;
  const { sessionToken, user } = useAuth();
  const [events, setEvents] = useState<EventOption[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [eventId, setEventId] = useState('');
  const [eventChooserOpen, setEventChooserOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [evidence, setEvidence] = useState<Partial<Record<EvidenceCategory, { uri: string; name: string; mimeType: string; size: number }>>>({});
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [terms, setTerms] = useState<ApplicationTerms | null>(null);
  const [acceptedTermsVersion, setAcceptedTermsVersion] = useState<string | null>(null);
  const termsAccepted = applicationTermsAccepted(terms, acceptedTermsVersion);
  const [ownerLiveAvailable, setOwnerLiveAvailable] = useState<boolean | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [statusStale, setStatusStale] = useState(false);
  const [oneAllocationAccepted, setOneAllocationAccepted] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [agreementAccepted, setAgreementAccepted] = useState<Record<string, string | null>>({});
  const [signerNames, setSignerNames] = useState<Record<string, string>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const mutationPending = useRef(false);
  const loadSequence = useRef(0);
  const [error, setError] = useState('');
  const [gbpOnlyBlocked, setGbpOnlyBlocked] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async (refresh = false) => {
    const request = ++loadSequence.current;
    if (!sessionToken || user?.role !== 'PROMOTER') {
      setLoading(false);
      return;
    }
    try {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setError('');
      const result = await apiRequest<EarlyPayoutResponse>(
        '/api/mobile/promoter/early-payout', {}, sessionToken,
      );
      if (request !== loadSequence.current) return;
      setTerms(currentApplicationTerms(result));
      setOwnerLiveAvailable(typeof result.ownerLiveFundingAvailable === 'boolean' ? result.ownerLiveFundingAvailable : null);
      setLastChecked(new Date());
      setStatusStale(false);
      setEvents(result.events || []);
      setApplications(result.applications || []);
      setGbpOnlyBlocked(false);
    } catch (reason) {
      if (request !== loadSequence.current) return;
      setStatusStale(true);
      if (reason instanceof ApiRequestError && reason.status === 403 && (reason.data as { code?: string } | null)?.code === 'GBP_ONLY') {
        setGbpOnlyBlocked(true);
        setEvents([]);
        setApplications([]);
      }
      setError(reason instanceof Error ? reason.message : 'Unable to load applications.');
    } finally {
      if (request === loadSequence.current) { setLoading(false); setRefreshing(false); }
    }
  }, [sessionToken, user?.role]);

  useFocusEffect(useCallback(() => {
    void load();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void load(true); });
    return () => { subscription.remove(); ++loadSequence.current; };
  }, [load]));
  useEffect(() => {
    setEvents([]); setApplications([]); setTerms(null); setLastChecked(null); setOwnerLiveAvailable(null);
    setAcceptedTermsVersion(null); setAgreementAccepted({}); setSignerNames({}); setEvidence({});
    setEventId(''); setAmount(''); setPurpose(''); setAccepted(false); setOneAllocationAccepted(false);
  }, [sessionToken]);

  const selectedEvent = events.find(event => event.id === eventId);
  const validAmount = /^\d+(?:\.\d{1,2})?$/.test(amount.trim()) &&
    Number(amount) > 0 && Number(amount) <= 100000 &&
    !!selectedEvent?.earlyPayout && !selectedEvent.earlyPayout.blocked &&
    Number(amount) <= selectedEvent.earlyPayout.absoluteRemaining;
  const canSubmit = !!sessionToken && !!eventId && validAmount &&
    purpose.trim().length >= 15 && purpose.trim().length <= 1000 &&
    EVIDENCE_TYPES.every(kind => !!evidence[kind.category]) &&
    accepted && termsAccepted && oneAllocationAccepted && !saving && !statusStale && !refreshing;

  async function chooseDocument(category: EvidenceCategory) {
    try {
      const picked = await ExpoFile.pickFileAsync({ mimeTypes: ['application/pdf', 'image/jpeg', 'image/png'] });
      if (picked.canceled) return;
      const file = picked.result;
      const extension = file.name.toLowerCase().split('.').pop();
      if (!['pdf', 'jpg', 'jpeg', 'png'].includes(extension || '')) throw new Error('Choose a PDF, JPG or PNG document.');
      if (file.size <= 0 || file.size > 4 * 1024 * 1024) throw new Error('Document must be 4 MB or smaller.');
      const mimeType = extension === 'pdf' ? 'application/pdf' : extension === 'png' ? 'image/png' : 'image/jpeg';
      setEvidence(previous => ({ ...previous, [category]: { uri: file.uri, name: file.name, mimeType, size: file.size } }));
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to choose document.');
    }
  }

  async function uploadDocument(applicationId: string, category: EvidenceCategory, selectedFile: { uri: string; name: string; mimeType: string }) {
    if (!sessionToken) throw new Error('Session expired.');
    const form = new FormData();
    form.append('applicationId', applicationId);
    form.append('category', category);
    // React Native supports a file URI for multipart uploads.
    form.append('file', { uri: selectedFile.uri, name: selectedFile.name, type: selectedFile.mimeType } as unknown as Blob);
    const response = await fetch(API_BASE + '/api/mobile/promoter/early-payout/documents', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + sessionToken, accept: 'application/json' },
      body: form,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || 'Document upload failed.');
  }

  async function replaceDocument(applicationId: string, category: EvidenceCategory) {
    try {
      const picked = await ExpoFile.pickFileAsync({ mimeTypes: ['application/pdf', 'image/jpeg', 'image/png'] });
      if (picked.canceled) return;
      const file = picked.result;
      const ext = file.name.toLowerCase().split('.').pop();
      if (!['pdf', 'jpg', 'jpeg', 'png'].includes(ext || '') || file.size <= 0 || file.size > 4 * 1024 * 1024) {
        throw new Error('Choose a PDF, JPG or PNG document of at most 4 MB.');
      }
      const mimeType = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg';
      setUploadingKey(applicationId + category); setError('');
      await uploadDocument(applicationId, category, { uri: file.uri, name: file.name, mimeType });
      setMessage('Document uploaded. Admin verification is pending.');
      await load(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to replace document.');
    } finally { setUploadingKey(null); }
  }

  async function signFundingAgreement(app: Application) {
    const key = agreementConsentKey(app.id, app.fundingAgreement);
    if (!sessionToken || !key || agreementAccepted[app.id] !== key ||
        (signerNames[app.id] || '').trim().length < 3 || saving || statusStale || refreshing || app.isFrozen) return;
    Alert.alert('Sign funding agreement?', 'This records your electronic agreement only. No money is transferred or authorised.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign agreement', onPress: () => void performSignFundingAgreement(app) },
    ]);
  }

  async function performSignFundingAgreement(app: Application) {
    const key = agreementConsentKey(app.id, app.fundingAgreement);
    if (!sessionToken || !app.fundingAgreement || !key || agreementAccepted[app.id] !== key ||
        (signerNames[app.id] || '').trim().length < 3 || saving || mutationPending.current || statusStale || refreshing || app.isFrozen) return;
    mutationPending.current = true;
    try {
      setSaving(true); setError(''); setMessage('');
      const result = await apiRequest<{ success: true; message: string }>(
        '/api/mobile/promoter/early-payout/funding-agreement',
        { method: 'POST', body: JSON.stringify({
          applicationId: app.id, signerName: (signerNames[app.id] || '').trim(),
          accepted: true, version: app.fundingAgreement.version,
          agreementBindingVersion: 1, expectedDocumentHash: app.fundingAgreement.documentHash,
          declaration: 'I am authorised to act for the promoter, I have read the entire funding agreement, and I agree electronically to its stated conditions for this application.',
        }) }, sessionToken,
      );
      setAgreementAccepted(old => ({ ...old, [app.id]: null }));
      setMessage(result.message || 'Agreement signed. Funding is still subject to admin verification.');
      await load(true);
    } catch (reason) {
      setAgreementAccepted(old => ({ ...old, [app.id]: null }));
      await load(true);
      setError(reason instanceof Error ? reason.message : 'Unable to sign agreement.');
    } finally { mutationPending.current = false; setSaving(false); }
  }

  async function submit() {
    if (!sessionToken || !canSubmit) return;
    Alert.alert(
      'Submit eligibility application?',
      'OutNow will review the seven requirements and financial risk. Submitting does not release money or guarantee funding.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Submit application', onPress: () => void performSubmit() },
      ],
    );
  }

  async function performSubmit() {
    if (!sessionToken || !canSubmit || !terms || mutationPending.current) return;
    mutationPending.current = true;
    try {
      setSaving(true);
      setError('');
      setMessage('');
      const result = await apiRequest<{ success: true; id: string; message: string }>(
        '/api/mobile/promoter/early-payout',
        {
          method: 'POST',
          body: JSON.stringify({
            eventId, amount: Number(amount), purpose: purpose.trim(),
            acceptAgreement: accepted, acceptTerms: termsAccepted, acceptOneAllocationRule: oneAllocationAccepted, termsVersion: terms.version,
          }),
        },
        sessionToken,
      );
      const failures: string[] = [];
      for (const kind of EVIDENCE_TYPES) {
        const file = evidence[kind.category];
        if (!file) continue;
        try {
          setUploadingKey(kind.category);
          await uploadDocument(result.id, kind.category, file);
        } catch (reason) {
          failures.push(kind.label + ': ' + (reason instanceof Error ? reason.message : 'Upload failed'));
        }
      }
      setEvidence({});
      setEventId('');
      setAmount('');
      setPurpose('');
      setAccepted(false);
      setAcceptedTermsVersion(null);
      setOneAllocationAccepted(false);
      setExpandedId(result.id);
      await load(true);
      if (failures.length) {
        setError('Application created, but some documents failed to upload. Retry them in Your applications: ' + failures.join('; '));
      } else { setMessage('Application and all three documents submitted for admin review.'); }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not submit application.');
    } finally {
      mutationPending.current = false;
      setSaving(false);
    }
  }

  if (user?.role !== 'PROMOTER') {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.center}>
          <Text style={styles.heading}>Promoter access required</Text>
          <Pressable onPress={() => router.back()}><Text style={styles.link}>Go back</Text></Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (gbpOnlyBlocked) {
    return (
      <SafeAreaView edges={['top']} style={styles.screen}>
        <View style={styles.center}>
          <Text style={styles.heading}>Early payout is GBP only</Text>
          <Text style={styles.muted}>This feature is available only to UK promoters with GBP events. Your normal event earnings and regular payouts are unchanged.</Text>
          <Pressable onPress={() => router.replace('/promoter/payouts' as never)} accessibilityRole="button">
            <Text style={styles.link}>Back to payouts</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} accessibilityLabel="Back to payouts" style={styles.backButton}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Early payouts</Text>
        <Pressable onPress={() => void load(true)} accessibilityLabel="Refresh early payout status" style={styles.backButton}>
          <Text style={styles.refreshText}>↻</Text>
        </Pressable>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={dark ? "#b895fa" : "#7c3aed"} />}>
        <Text style={styles.title}>GBP early payout</Text>
        <Text style={styles.description}>Apply for an advance of up to 50% of eligible event earnings, sign your separate funding agreement and track its progress. Only OutNow can authorise a transfer.</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{ownerLiveAvailable === true ? 'Owner-authorised live funding' : 'Funding availability'}</Text>
          <Text style={styles.muted}>{ownerLiveAvailable === true ? 'Live GBP processing is configured. Every advance still requires eligible earnings, signed terms, risk checks and explicit Owner authorisation.' : 'Application review remains available. Live funding availability is confirmed by OutNow during review.'}</Text>
          <Text style={styles.help}>{statusStale ? 'Refresh failed — showing previously retrieved records. Refresh before submitting or signing.' : lastChecked ? 'Last checked: ' + lastChecked.toLocaleString('en-GB') : 'Checking current funding status…'}</Text>
        </View>

        {!!error && <View style={styles.errorBox}><Text style={styles.errorText}>{error}</Text></View>}
        {!!message && <View style={styles.successBox}><Text style={styles.successText}>{message}</Text></View>}

        {loading ? <ActivityIndicator size="large" color="#7c3aed" style={{ marginVertical: 40 }} /> : (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Request a review</Text>

              <Text style={styles.label}>Upcoming approved event</Text>
              <Pressable style={styles.input} accessibilityRole="button"
                onPress={() => setEventChooserOpen(!eventChooserOpen)}>
                <Text style={selectedEvent ? styles.inputText : styles.placeholder}>
                  {selectedEvent ? `${selectedEvent.title} · ${formatDate(selectedEvent.date)}` : 'Choose an event'}
                </Text>
                <Text style={styles.arrow}>⌄</Text>
              </Pressable>
              {eventChooserOpen && <View style={styles.eventList}>
                {events.length === 0 && <Text style={styles.muted}>No eligible upcoming events are available.</Text>}
                {events.map(event => (
                  <Pressable key={event.id} disabled={event.earlyPayout.blocked} style={[styles.eventItem, event.earlyPayout.blocked && styles.disabled]} onPress={() => {
                    setEventId(event.id);
                    setEventChooserOpen(false);
                  }}>
                    <Text style={styles.eventName}>{event.title}</Text>
                    <Text style={styles.muted}>{formatDate(event.date)} · {event.venue} · {event.earlyPayout.blocked ? 'No allowance available' : `Up to ${formatMoney(event.earlyPayout.absoluteRemaining)}`}</Text>
                  </Pressable>
                ))}
              </View>}

              <View style={{ paddingVertical: 10 }}>
                <Text style={styles.help}>
                  One approved early-payout allocation per event. Later ticket sales do not reopen
                  applications or automatically increase the advance. Any remaining earnings are
                  settled normally when eligible after the event.
                </Text>
              </View>
              {!!selectedEvent?.earlyPayout && <View style={{ paddingVertical: 8, gap: 5 }}>
                <Text style={styles.muted}>Tier: {selectedEvent.earlyPayout.tier} ({selectedEvent.earlyPayout.tierPercent}% standard allowance)</Text>
                <Text style={styles.muted}>Eligible unsettled GBP earnings: {formatMoney(selectedEvent.earlyPayout.eligibleNet)}</Text>
                <Text style={styles.muted}>Already requested or allocated: {formatMoney(selectedEvent.earlyPayout.committed)}</Text>
                <Text style={styles.muted}>Standard remaining: {formatMoney(selectedEvent.earlyPayout.standardRemaining)}</Text>
                <Text style={styles.muted}>Absolute remaining (50% cap): {formatMoney(selectedEvent.earlyPayout.absoluteRemaining)}</Text>
                {Number(amount) > selectedEvent.earlyPayout.standardRemaining && Number(amount) <= selectedEvent.earlyPayout.absoluteRemaining &&
                  <Text style={styles.help}>Above your normal tier. OutNow can consider a documented admin exception after all seven checks.</Text>}
                {selectedEvent.earlyPayout.message && <Text style={styles.help}>{selectedEvent.earlyPayout.message}</Text>}
              </View>}
              <Text style={styles.label}>Amount requested (£)</Text>
              <TextInput style={styles.input} keyboardType="decimal-pad" placeholder="e.g. 1500.00"
                placeholderTextColor={dark ? "#a49ab4" : "#9ca3af"} value={amount} onChangeText={setAmount} maxLength={12} />
              {!!selectedEvent?.earlyPayout && Number(amount) > selectedEvent.earlyPayout.absoluteRemaining && <Text style={styles.errorText}>Exceeds the remaining 50% cap for this event.</Text>}

              <Text style={styles.label}>Purpose of the request</Text>
              <TextInput style={[styles.input, styles.multiline]} multiline textAlignVertical="top"
                placeholder="Describe how funds would support this event (at least 15 characters)"
                placeholderTextColor={dark ? "#a49ab4" : "#9ca3af"} value={purpose} onChangeText={setPurpose} maxLength={1000} />

              <Text style={styles.help}>Upload each supporting document (PDF, JPG or PNG, max 4 MB). Only authorised OutNow admins may download them. Do not upload IDs or selfies here — use Stripe Identity.</Text>
              {EVIDENCE_TYPES.map(kind => (
                <View key={kind.category}>
                  <Text style={styles.label}>{kind.label} *</Text>
                  <Pressable accessibilityRole="button" style={styles.fileButton}
                    onPress={() => void chooseDocument(kind.category)}>
                    <Text style={styles.fileButtonText}>{evidence[kind.category]?.name || 'Choose PDF / JPG / PNG'}</Text>
                  </Pressable>
                </View>
              ))}
              <View style={{ backgroundColor: dark ? '#211a32' : '#f5f3ff', borderRadius: 12, borderWidth: 1, borderColor: dark ? '#675283' : '#ddd6fe', padding: 12, marginTop: 14 }}>
                <Text style={styles.cardTitle}>GBP Early Payout Terms &amp; Conditions</Text>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: showTerms }} onPress={() => setShowTerms(!showTerms)}>
                  <Text style={styles.link}>{showTerms ? 'Hide full terms ↑' : 'Read full terms ↓'}</Text>
                </Pressable>
                {!terms && <Text style={styles.help}>Current terms could not be loaded. Refresh to read and accept the exact version.</Text>}
                {showTerms && terms && <View style={{ marginTop: 8, gap: 8 }}>
                  {terms.sections.map(({heading, body}) => <View key={heading}>
                    <Text style={styles.checkName}>{heading}</Text>
                    <Text style={styles.muted}>{body}</Text>
                  </View>)}
                  <Text style={styles.muted}>Version: {terms.version}. Funding requires a separate signed agreement; this form authorises no transfer.</Text>
                </View>}
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: termsAccepted }}
                  style={styles.agreement} disabled={!terms} onPress={() => setAcceptedTermsVersion(termsAccepted ? null : terms?.version ?? null)}>
                  <Text style={styles.checkbox}>{termsAccepted ? '☑' : '☐'}</Text>
                  <Text style={styles.agreementText}>I have read and agree to the GBP Early Payout Terms & Conditions, including the absolute 50% cap, verification and separate funding authorisation. Required.</Text>
                </Pressable>
              </View>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: oneAllocationAccepted }}
                accessibilityLabel="Required: I understand I cannot apply again after one allocation is approved for this event, even if sales increase."
                style={styles.agreement} onPress={() => setOneAllocationAccepted(!oneAllocationAccepted)}>
                <Text style={styles.checkbox}>{oneAllocationAccepted ? '☑' : '☐'}</Text>
                <Text style={styles.agreementText}>Required — I understand that once my early-payout allocation is approved, I cannot request another early payout for this event, even if ticket sales increase.</Text>
              </Pressable>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: accepted }}
                style={styles.agreement} onPress={() => setAccepted(!accepted)}>
                <Text style={styles.checkbox}>{accepted ? '☑' : '☐'}</Text>
                <Text style={styles.agreementText}>I confirm my application is accurate. Future funding requires a separate signed agreement, financial review and written approval. This acknowledgement is not a binding payout agreement.</Text>
              </Pressable>

              <Pressable disabled={!canSubmit} style={[styles.primary, !canSubmit && styles.disabled]} onPress={() => void submit()}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Submit eligibility application</Text>}
              </Pressable>
              <Text style={styles.disclaimer}>Applications do not automatically approve or release any funds.</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Your applications</Text>
              {applications.length === 0 ? <Text style={styles.muted}>No early payout applications yet.</Text> :
                applications.map(app => {
                  const expanded = expandedId === app.id;
                  const completed = app.checks.filter(check => check.done).length;
                  const tracking = earlyPayoutTracking(app);
                  const consentKey = agreementConsentKey(app.id, app.fundingAgreement);
                  const agreementChecked = consentKey !== null && agreementAccepted[app.id] === consentKey;
                  const canSign = !!consentKey && agreementChecked && !app.isFrozen && !statusStale && !refreshing && !saving && (signerNames[app.id] || '').trim().length >= 3;
                  return <View key={app.id} style={styles.application}>
                    <Pressable onPress={() => setExpandedId(expanded ? null : app.id)} accessibilityRole="button" accessibilityState={{ expanded }}>
                      <Text style={styles.eventName}>{app.eventTitle}</Text>
                      <Text style={styles.money}>{formatMoney(app.amount)}</Text>
                      <Text style={styles.muted}>{app.status.replace(/_/g, ' ')} · {completed}/7 requirements verified</Text>
                      <View style={{ padding: 12, borderRadius: 10, marginTop: 10,
                        backgroundColor: tracking.review ? (dark ? '#3c2b18' : '#fff7ed') : (dark ? '#29213b' : '#f3f0fd'), gap: 4 }}>
                        <Text style={[styles.checkName, { fontSize: 13 }]}>{tracking.title}</Text>
                        <Text style={styles.muted}>{tracking.message}</Text>
                        <Text style={styles.help}>{tracking.note}</Text>
                      </View>
                      <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.min(100, completed / 7 * 100)}%` }]} /></View>
                      <Text style={styles.link}>{expanded ? 'Hide requirements ↑' : 'View requirements ↓'}</Text>
                    </Pressable>
                    {expanded && <>
                      {app.checks.map(check => (
                        <View key={check.key} style={styles.checkRow}>
                          <Text style={[styles.checkIndicator, check.done && styles.checkVerified]}>{check.done ? '✓' : '○'}</Text>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.checkName}>{check.label}</Text>
                            <Text style={styles.muted}>{check.status === 'VERIFIED' ? 'Verified' : check.status === 'REJECTED' ? 'Rejected — action needed' : 'Pending review'}</Text>
                            {!!check.note && <Text style={styles.muted}>{check.note}</Text>}
                          </View>
                        </View>
                      ))}
                      <Text style={styles.cardTitle}>Evidence documents</Text>
                      {EVIDENCE_TYPES.map(kind => {
                        const doc = app.documents?.find(d => d.category === kind.category);
                        return <View key={kind.category} style={styles.evidenceRow}>
                          <Text style={styles.checkName}>{kind.label}</Text>
                          <Text style={[styles.muted, doc && styles.uploaded]}>{doc ? doc.filename : 'Not uploaded'}</Text>
                          {['SUBMITTED', 'IN_REVIEW'].includes(app.status) &&
                            <Pressable disabled={!!uploadingKey} style={styles.fileButton}
                              onPress={() => void replaceDocument(app.id, kind.category)}>
                              <Text style={styles.fileButtonText}>{uploadingKey === app.id + kind.category ? 'Uploading…' : doc ? 'Replace document' : 'Upload document'}</Text>
                            </Pressable>}
                        </View>;
                      })}
                      <View style={{ backgroundColor: dark ? '#231b34' : '#f5f3ff', padding: 14, borderRadius: 12, marginTop: 12, gap: 7 }}>
                        <Text style={styles.cardTitle}>Advance funding and recovery</Text>
                        <Text style={styles.muted}>Requested: {formatMoney(app.amount)} · Approved: {app.approvedAmount == null ? 'Pending' : formatMoney(app.approvedAmount)}</Text>
                        <Text style={styles.muted}>{tracking.recordedLabel}: {formatMoney(app.fundedAmount ?? NaN)}</Text>
                        <Text style={styles.muted}>{tracking.recoveryLabel}: {formatMoney(app.totalRecovered ?? NaN)}</Text>
                        <Text style={styles.muted}>{tracking.outstandingLabel}: {formatMoney(app.outstandingAmount ?? NaN)}</Text>
                        {tracking.mode === 'live' && <Text style={styles.help}>Recorded recovery offsets are applied against eligible event earnings. They do not represent an additional bank payment or a new advance.</Text>}
                        {!!app.fundingReadiness && <Text style={styles.muted}>Funding readiness: {app.fundingReadiness.status.replace(/_/g, ' ')} · {formatMoney(app.fundingReadiness.amount)}</Text>}
                        {!!app.fundingBatch && <>
                          <Text style={styles.checkName}>{tracking.batchLabel}</Text>
                          <Text style={styles.muted}>Plan amount: {formatMoney(app.fundingBatch.amount)} · {app.fundingBatch.reconciledSources}/{app.fundingBatch.sourceCount} sources reconciled</Text>
                          <Text style={styles.muted}>Reserved amount awaiting transfer/reconciliation: {formatMoney(app.fundingBatch.pendingAllocation)}</Text>
                        </>}
                        <Text style={styles.help}>{tracking.note}</Text>
                        {(app.recoveryEntries || []).map(entry => (
                          <Text key={entry.id} style={styles.muted}>
                            {formatDate(entry.createdAt)} · {entry.kind} · {formatMoney(entry.amount)} · {entry.reference}
                          </Text>
                        ))}
                        {!app.recoveryEntries?.length && <Text style={styles.muted}>No recovery deductions or adjustments recorded.</Text>}
                      </View>
                      {!!app.fundingAgreement && <View style={{ borderWidth: 1, borderColor: dark ? '#675283' : '#c4b5fd', borderRadius: 12, padding: 14, marginTop: 12, gap: 9 }}>
                        <Text style={styles.cardTitle}>Separate GBP funding agreement</Text>
                        <Text style={styles.muted}>Agreement amount: {formatMoney(app.fundingAgreement.amount)}</Text>
                        <Text style={styles.muted}>Agreement version: {app.fundingAgreement.version}</Text>
                        <Text style={styles.help}>This is distinct from the application terms. Read the entire agreement before signing.</Text>
                        <View style={{ maxHeight: 260, borderColor: dark ? '#514065' : '#ddd6fe', borderWidth: 1, borderRadius: 9, padding: 10 }}>
                          <ScrollView nestedScrollEnabled>
                            <Text selectable style={{ color: dark ? '#e7dff2' : '#374151', fontSize: 12, lineHeight: 19 }}>{app.fundingAgreement.text}</Text>
                          </ScrollView>
                        </View>
                        {app.fundingAgreement.signed ? <>
                          <Text style={styles.uploaded}>Signed by {app.fundingAgreement.signerName} · {app.fundingAgreement.signedAt ? formatDate(app.fundingAgreement.signedAt) : 'Date recorded'}</Text>
                          <Text style={styles.muted}>Administrative clearance: {app.fundingAgreement.administrativelyClearedAt ? 'Recorded' : 'Pending'}</Text>
                        </> : <>
                          <Text style={styles.label}>Full legal name of authorised signatory</Text>
                          <TextInput style={styles.input} value={signerNames[app.id] || ''}
                            onChangeText={value => setSignerNames(old => ({ ...old, [app.id]: value }))}
                            autoCapitalize="words" placeholder="Legal name" placeholderTextColor={dark ? "#a49ab4" : "#9ca3af"} maxLength={150}/>
                          {!consentKey && <Text style={styles.help}>Refresh to retrieve the current agreement before signing.</Text>}
                          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreementChecked }} disabled={!consentKey || !!app.isFrozen}
                            style={styles.agreement} onPress={() => setAgreementAccepted(old => ({ ...old, [app.id]: agreementChecked ? null : consentKey }))}>
                            <Text style={styles.checkbox}>{agreementChecked ? '☑' : '☐'}</Text>
                            <Text style={styles.agreementText}>I am authorised to act for the promoter, I have read the entire funding agreement, and I agree electronically to its stated conditions for this application.</Text>
                          </Pressable>
                          <Pressable style={[styles.primary, !canSign && styles.disabled]}
                            disabled={!canSign} accessibilityRole="button"
                            onPress={() => void signFundingAgreement(app)}>
                            <Text style={styles.primaryText}>Sign funding agreement</Text>
                          </Pressable>
                        </>}
                      </View>}
                      {!!app.reviewNotes && <Text style={styles.reviewNote}>Admin response: {app.reviewNotes}</Text>}
                    </>}
                  </View>;
                })}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(dark: boolean) {
  return StyleSheet.create({
  screen: { flex: 1, backgroundColor: (dark ? '#0d0b14' : '#f8f7ff') },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 12 },
  headerTitle: { fontSize: 17, color: (dark ? '#f8f5ff' : '#111827'), fontWeight: '800' },
  backButton: { height: 38, width: 38, backgroundColor: (dark ? '#171320' : '#fff'), borderRadius: 19, borderWidth: 1, borderColor: (dark ? '#342a48' : '#e9e5fa'), alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 30, color: (dark ? '#f8f5ff' : '#111827'), marginTop: -5 },
  refreshText: { fontSize: 25, color: (dark ? '#9866f6' : '#7c3aed') },
  content: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 55, gap: 17 },
  eyebrow: { color: (dark ? '#9866f6' : '#7c3aed'), fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: (dark ? '#f8f5ff' : '#111827'), fontSize: 29, fontWeight: '900' },
  description: { color: (dark ? '#b8adc9' : '#566074'), lineHeight: 21, fontSize: 13 },
  card: { backgroundColor: (dark ? '#171320' : '#fff'), borderColor: (dark ? '#392e4c' : '#e5e0f3'), borderWidth: 1, borderRadius: 20, padding: 18, gap: 8 },
  cardTitle: { color: (dark ? '#f8f5ff' : '#111827'), fontSize: 18, fontWeight: '900', marginBottom: 6 },
  label: { color: (dark ? '#e7dff2' : '#374151'), fontWeight: '800', fontSize: 12, marginTop: 12 },
  input: { borderWidth: 1, borderColor: (dark ? '#514065' : '#ddd6fe'), backgroundColor: (dark ? '#211a2f' : '#faf9ff'), paddingHorizontal: 13, paddingVertical: 13, borderRadius: 11, color: (dark ? '#f8f5ff' : '#111827'), minHeight: 48, fontSize: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  inputText: { flex: 1, fontSize: 13, color: (dark ? '#f8f5ff' : '#111827') },
  placeholder: { flex: 1, color: (dark ? '#a49ab4' : '#9ca3af'), fontSize: 13 },
  arrow: { fontSize: 19, color: (dark ? '#c4b5fd' : '#6d28d9') },
  multiline: { minHeight: 83 },
  eventList: { backgroundColor: (dark ? '#20192e' : '#f7f4ff'), borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: (dark ? '#514065' : '#ddd6fe') },
  eventItem: { padding: 14, borderBottomColor: (dark ? '#392e4c' : '#e5e0f3'), borderBottomWidth: 1 },
  eventName: { color: (dark ? '#f8f5ff' : '#111827'), fontWeight: '800', fontSize: 14 },
  help: { color: (dark ? '#b3a8c2' : '#6b7280'), fontSize: 11, lineHeight: 17, marginTop: 9 },
  fileButton: { borderWidth: 1, borderColor: (dark ? '#8061b7' : '#a78bfa'), borderRadius: 11, backgroundColor: (dark ? '#231b34' : '#f5f3ff'), padding: 14, marginTop: 6 },
  fileButtonText: { color: (dark ? '#c4b5fd' : '#6d28d9'), fontSize: 12, fontWeight: '800' },
  evidenceRow: { paddingVertical: 8, gap: 4 },
  uploaded: { color: (dark ? '#86efac' : '#15803d') },
  muted: { color: (dark ? '#b3a8c2' : '#6b7280'), fontSize: 12, lineHeight: 18 },
  agreement: { flexDirection: 'row', gap: 12, paddingVertical: 14, alignItems: 'flex-start' },
  checkbox: { color: (dark ? '#9866f6' : '#7c3aed'), fontSize: 24, marginTop: -3 },
  agreementText: { color: (dark ? '#e7dff2' : '#374151'), flex: 1, lineHeight: 19, fontSize: 12 },
  primary: { paddingVertical: 15, minHeight: 48, borderRadius: 12, backgroundColor: (dark ? '#9866f6' : '#7c3aed'), alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  disclaimer: { color: (dark ? '#b3a8c2' : '#6b7280'), textAlign: 'center', fontSize: 11, marginTop: 5 },
  application: { borderTopWidth: 1, borderTopColor: (dark ? '#3a304c' : '#ede9f7'), paddingTop: 14, paddingBottom: 10, marginTop: 10, gap: 6 },
  money: { color: (dark ? '#c4b5fd' : '#6d28d9'), fontWeight: '900', fontSize: 18, marginTop: 3 },
  progressTrack: { height: 7, backgroundColor: (dark ? '#332946' : '#eee8fa'), borderRadius: 8, overflow: 'hidden', marginTop: 10 },
  progressFill: { backgroundColor: (dark ? '#9866f6' : '#7c3aed'), height: 7, borderRadius: 8 },
  link: { color: (dark ? '#9866f6' : '#7c3aed'), fontWeight: '800', marginTop: 8, fontSize: 12 },
  checkRow: { flexDirection: 'row', gap: 12, borderBottomWidth: 1, borderBottomColor: (dark ? '#362b48' : '#f0edf8'), paddingVertical: 9 },
  checkIndicator: { color: (dark ? '#a49ab4' : '#9ca3af'), fontWeight: '900', fontSize: 21 },
  checkVerified: { color: '#16a34a' },
  checkName: { color: (dark ? '#f8f5ff' : '#111827'), fontWeight: '700', fontSize: 12 },
  reviewNote: { color: (dark ? '#e7dff2' : '#374151'), fontSize: 12, lineHeight: 18, marginTop: 10, backgroundColor: (dark ? '#2a213b' : '#f3f0fd'), padding: 11, borderRadius: 8 },
  errorBox: { padding: 13, backgroundColor: (dark ? '#341b26' : '#fee2e2'), borderRadius: 10 },
  errorText: { color: (dark ? '#fda4af' : '#991b1b'), fontSize: 13 },
  successBox: { padding: 13, backgroundColor: (dark ? '#173326' : '#dcfce7'), borderRadius: 10 },
  successText: { color: (dark ? '#86efac' : '#166534'), fontSize: 13 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16 },
  heading: { fontSize: 18, fontWeight: '800', color: (dark ? '#f8f5ff' : '#111827') },
});

}
const lightStyles = createStyles(false);
const darkStyles = createStyles(true);
