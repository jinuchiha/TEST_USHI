import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Action,
  ActionType,
  Case,
  actionsApi,
  casesApi,
  CreateActionPayload,
} from '../../src/api';

const ACTION_TYPES: ActionType[] = [
  'Call',
  'Email',
  'SMS',
  'WhatsApp',
  'Field Visit',
  'Status Update',
  'Remark',
];

const STATUS_COLORS: Record<string, string> = {
  PTP: '#f59e0b',
  CB: '#3b82f6',
  Paid: '#10b981',
  NIP: '#8b5cf6',
  'UNDER NEGO': '#f59e0b',
  WIP: '#3b82f6',
  RTP: '#ef4444',
  NCC: '#ef4444',
  UTR: '#ef4444',
  NITP: '#ef4444',
  Dispute: '#ef4444',
  Closed: '#64748b',
  Hold: '#f59e0b',
  New: '#8b5cf6',
  FIP: '#f59e0b',
};

const ACTION_COLORS: Record<string, string> = {
  Call: '#10b981',
  Email: '#3b82f6',
  SMS: '#8b5cf6',
  WhatsApp: '#25d366',
  'Field Visit': '#f59e0b',
  'Status Update': '#0ea5e9',
  Remark: '#64748b',
};

function formatAED(amount: number): string {
  return `AED ${amount.toLocaleString('en-AE', { maximumFractionDigits: 0 })}`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-AE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

interface SectionCardProps {
  title: string;
  children: React.ReactNode;
}

function SectionCard({ title, children }: SectionCardProps) {
  return (
    <View style={s.card}>
      <Text style={s.cardTitle}>{title}</Text>
      {children}
    </View>
  );
}

interface RowProps {
  label: string;
  value: string;
  pressable?: boolean;
  onPress?: () => void;
}

function Row({ label, value, pressable, onPress }: RowProps) {
  return (
    <TouchableOpacity
      style={s.row}
      disabled={!pressable}
      onPress={onPress}
      activeOpacity={pressable ? 0.7 : 1}
    >
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={[s.rowValue, pressable && s.rowLink]}>{value}</Text>
    </TouchableOpacity>
  );
}

interface ActionRowProps {
  action: Action;
}

function ActionRow({ action }: ActionRowProps) {
  const color = ACTION_COLORS[action.type] ?? '#64748b';
  return (
    <View style={s.actionRow}>
      <View style={[s.actionBadge, { backgroundColor: color + '22' }]}>
        <Text style={[s.actionBadgeText, { color }]}>{action.type}</Text>
      </View>
      <View style={s.actionBody}>
        <Text style={s.actionNotes} numberOfLines={3}>
          {action.notes || 'No notes'}
        </Text>
        <Text style={s.actionMeta}>
          {formatDate(action.timestamp)}
        </Text>
      </View>
    </View>
  );
}

interface LogActionModalProps {
  caseId: string;
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

function LogActionModal({ caseId, visible, onClose, onSuccess }: LogActionModalProps) {
  const [selectedType, setSelectedType] = useState<ActionType>('Call');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [showTypePicker, setShowTypePicker] = useState(false);

  const reset = () => {
    setSelectedType('Call');
    setNotes('');
    setShowTypePicker(false);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSave = async () => {
    if (!notes.trim()) {
      Alert.alert('Missing Notes', 'Please enter notes for this action.');
      return;
    }
    setSaving(true);
    try {
      const payload: CreateActionPayload = {
        type: selectedType,
        notes: notes.trim(),
      };
      await actionsApi.create(caseId, payload);
      reset();
      onSuccess();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to log action';
      Alert.alert('Error', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        style={m.root}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={m.handle} />
        <View style={m.header}>
          <Text style={m.title}>Log Action</Text>
          <TouchableOpacity onPress={handleClose} style={m.closeBtn}>
            <Text style={m.closeTxt}>Cancel</Text>
          </TouchableOpacity>
        </View>

        <ScrollView style={m.body} keyboardShouldPersistTaps="handled">
          <Text style={m.label}>Action Type</Text>
          <TouchableOpacity
            style={m.picker}
            onPress={() => setShowTypePicker(!showTypePicker)}
          >
            <Text style={m.pickerValue}>{selectedType}</Text>
            <Text style={m.pickerArrow}>{showTypePicker ? '▲' : '▼'}</Text>
          </TouchableOpacity>

          {showTypePicker && (
            <View style={m.dropdown}>
              {ACTION_TYPES.map((t) => (
                <TouchableOpacity
                  key={t}
                  style={[
                    m.dropdownItem,
                    selectedType === t && m.dropdownItemActive,
                  ]}
                  onPress={() => {
                    setSelectedType(t);
                    setShowTypePicker(false);
                  }}
                >
                  <Text
                    style={[
                      m.dropdownText,
                      selectedType === t && m.dropdownTextActive,
                    ]}
                  >
                    {t}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <Text style={[m.label, { marginTop: 16 }]}>Notes</Text>
          <TextInput
            style={m.textarea}
            value={notes}
            onChangeText={setNotes}
            placeholder="Enter action details..."
            placeholderTextColor="#475569"
            multiline
            numberOfLines={5}
            textAlignVertical="top"
          />

          <TouchableOpacity
            style={[m.saveBtn, saving && m.saveBtnDisabled]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.85}
          >
            <Text style={m.saveBtnText}>
              {saving ? 'Saving...' : 'Log Action'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export default function CaseDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [caseData, setCaseData] = useState<Case | null>(null);
  const [loading, setLoading] = useState(true);
  const [contactToday, setContactToday] = useState(0);
  const [modalVisible, setModalVisible] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [caseRes, countRes] = await Promise.all([
        casesApi.getById(id),
        casesApi.getContactCountToday(id).catch(() => ({ count: 0 })),
      ]);
      setCaseData(caseRes.data);
      setContactToday(countRes.count);
    } catch (err) {
      Alert.alert('Error', 'Could not load case details.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleActionSuccess = useCallback(() => {
    setModalVisible(false);
    load();
  }, [load]);

  const callPhone = (phone: string) => {
    Linking.openURL(`tel:${phone}`).catch(() =>
      Alert.alert('Error', 'Could not open phone app.')
    );
  };

  if (loading) {
    return (
      <View style={s.loadingRoot}>
        <StatusBar style="light" />
        <Text style={s.loadingText}>Loading case...</Text>
      </View>
    );
  }

  if (!caseData) {
    return (
      <View style={s.loadingRoot}>
        <StatusBar style="light" />
        <Text style={s.loadingText}>Case not found.</Text>
        <TouchableOpacity onPress={() => router.back()}>
          <Text style={s.backLink}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const statusColor = STATUS_COLORS[caseData.crmStatus] ?? '#64748b';
  const recentHistory = [...(caseData.history ?? [])]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 5);

  return (
    <View style={s.root}>
      <StatusBar style="light" />

      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Text style={s.backArrow}>←</Text>
        </TouchableOpacity>
        <View style={s.topBarCenter}>
          <Text style={s.topTitle} numberOfLines={1}>
            {caseData.debtor.name}
          </Text>
          <View style={[s.statusBadge, { backgroundColor: statusColor + '22' }]}>
            <Text style={[s.statusBadgeText, { color: statusColor }]}>
              {caseData.crmStatus}
            </Text>
          </View>
        </View>
        <View style={s.contactToday}>
          <Text style={s.contactTodayNum}>{contactToday}</Text>
          <Text style={s.contactTodayLabel}>today</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={s.scroll}>
        <SectionCard title="Loan Details">
          <Row label="Bank" value={caseData.loan.bank} />
          <Row label="Product" value={caseData.loan.product} />
          <Row label="Account No." value={caseData.loan.accountNumber} />
          <Row label="Bucket" value={caseData.loan.bucket} />
          <Row
            label="Original Amount"
            value={formatAED(caseData.loan.originalAmount)}
          />
          <Row
            label="Current Balance"
            value={formatAED(caseData.loan.currentBalance)}
          />
          <Row label="Currency" value={caseData.loan.currency} />
        </SectionCard>

        <SectionCard title="Debtor Information">
          {caseData.debtor.phones.map((p, i) => (
            <Row
              key={`phone-${i}`}
              label={`Phone ${i + 1}`}
              value={p}
              pressable
              onPress={() => callPhone(p)}
            />
          ))}
          {caseData.debtor.emails.map((e, i) => (
            <Row key={`email-${i}`} label={`Email ${i + 1}`} value={e} />
          ))}
          {caseData.debtor.cnic ? (
            <Row label="CNIC" value={caseData.debtor.cnic} />
          ) : null}
          {caseData.debtor.eid ? (
            <Row label="Emirates ID" value={caseData.debtor.eid} />
          ) : null}
          {caseData.debtor.address ? (
            <Row label="Address" value={caseData.debtor.address} />
          ) : null}
        </SectionCard>

        <SectionCard title="Case Status">
          <Row label="CRM Status" value={caseData.crmStatus} />
          <Row label="Work Status" value={caseData.workStatus ?? '—'} />
          <Row label="Contact Status" value={caseData.contactStatus ?? '—'} />
          <Row label="Sub Status" value={caseData.subStatus ?? '—'} />
          <Row
            label="Created"
            value={formatDate(caseData.creationDate)}
          />
        </SectionCard>

        <SectionCard title="Assigned Officer">
          <Row label="Name" value={caseData.officer?.name ?? '—'} />
          <Row label="Agent Code" value={caseData.officer?.agentCode ?? '—'} />
          <Row label="Email" value={caseData.officer?.email ?? '—'} />
        </SectionCard>

        {recentHistory.length > 0 && (
          <SectionCard title={`Recent Activity (${recentHistory.length})`}>
            {recentHistory.map((action) => (
              <ActionRow key={action.id} action={action} />
            ))}
          </SectionCard>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      <View style={s.fabContainer}>
        <TouchableOpacity
          style={s.fab}
          onPress={() => setModalVisible(true)}
          activeOpacity={0.85}
        >
          <Text style={s.fabText}>+ Log Action</Text>
        </TouchableOpacity>
      </View>

      <LogActionModal
        caseId={id ?? ''}
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onSuccess={handleActionSuccess}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0f172a' },
  loadingRoot: {
    flex: 1,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: { color: '#64748b', fontSize: 16 },
  backLink: { color: '#3b82f6', fontSize: 15, marginTop: 16 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: Platform.OS === 'ios' ? 56 : 24,
    paddingBottom: 16,
    paddingHorizontal: 16,
    backgroundColor: '#1e293b',
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  backBtn: { padding: 4, marginRight: 12 },
  backArrow: { fontSize: 22, color: '#3b82f6', fontWeight: '600' },
  topBarCenter: { flex: 1 },
  topTitle: { fontSize: 16, fontWeight: '700', color: '#f8fafc', marginBottom: 4 },
  statusBadge: {
    alignSelf: 'flex-start',
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  contactToday: { alignItems: 'center', minWidth: 44 },
  contactTodayNum: { fontSize: 20, fontWeight: '800', color: '#3b82f6' },
  contactTodayLabel: { fontSize: 9, color: '#475569', textTransform: 'uppercase' },
  scroll: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 120 },
  card: {
    backgroundColor: '#1e293b',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#334155',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 3,
  },
  cardTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748b',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#0f172a',
  },
  rowLabel: { fontSize: 13, color: '#64748b', flex: 1 },
  rowValue: {
    fontSize: 13,
    color: '#f1f5f9',
    fontWeight: '600',
    flex: 1.5,
    textAlign: 'right',
  },
  rowLink: { color: '#3b82f6', textDecorationLine: 'underline' },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#0f172a',
  },
  actionBadge: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginRight: 10,
    marginTop: 2,
  },
  actionBadgeText: { fontSize: 11, fontWeight: '700' },
  actionBody: { flex: 1 },
  actionNotes: { fontSize: 13, color: '#cbd5e1' },
  actionMeta: { fontSize: 11, color: '#475569', marginTop: 4 },
  fabContainer: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 32 : 24,
    left: 16,
    right: 16,
  },
  fab: {
    backgroundColor: '#3b82f6',
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: 'center',
    shadowColor: '#3b82f6',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 10,
  },
  fabText: { fontSize: 16, fontWeight: '700', color: '#fff' },
});

const m = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  handle: {
    width: 36,
    height: 4,
    backgroundColor: '#334155',
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 12,
    marginBottom: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  title: { fontSize: 18, fontWeight: '700', color: '#f8fafc' },
  closeBtn: { padding: 4 },
  closeTxt: { fontSize: 15, color: '#64748b' },
  body: { padding: 20 },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  picker: {
    backgroundColor: '#1e293b',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pickerValue: { fontSize: 15, color: '#f8fafc', fontWeight: '600' },
  pickerArrow: { fontSize: 12, color: '#64748b' },
  dropdown: {
    backgroundColor: '#1e293b',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    marginTop: 4,
    overflow: 'hidden',
  },
  dropdownItem: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#0f172a',
  },
  dropdownItemActive: { backgroundColor: '#3b82f620' },
  dropdownText: { fontSize: 15, color: '#94a3b8' },
  dropdownTextActive: { color: '#3b82f6', fontWeight: '700' },
  textarea: {
    backgroundColor: '#1e293b',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 15,
    color: '#f8fafc',
    minHeight: 120,
  },
  saveBtn: {
    backgroundColor: '#3b82f6',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 40,
    shadowColor: '#3b82f6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 6,
  },
  saveBtnDisabled: { opacity: 0.6 },
  saveBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
});
