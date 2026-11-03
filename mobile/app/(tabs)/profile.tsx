import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { loginApi, casesApi, Case } from '../../src/api';

interface StoredUser {
  id: string;
  name: string;
  email: string;
  role: string;
  agentCode: string;
}

interface InfoRowProps {
  label: string;
  value: string;
}

function InfoRow({ label, value }: InfoRowProps) {
  return (
    <View style={s.infoRow}>
      <Text style={s.infoLabel}>{label}</Text>
      <Text style={s.infoValue}>{value}</Text>
    </View>
  );
}

export default function ProfileScreen() {
  const [user, setUser] = useState<StoredUser | null>(null);
  const [cases, setCases] = useState<Case[]>([]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loginApi.getStoredUser(), casesApi.list(1, 200)]).then(
      ([u, res]) => {
        if (cancelled) return;
        setUser(u);
        setCases(res.data ?? []);
      }
    ).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogout = useCallback(() => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await loginApi.clearSession();
          router.replace('/(auth)/login');
        },
      },
    ]);
  }, []);

  const myId = user?.id ?? '';
  const myCases = cases.filter((c) => c.officer?.id === myId);
  const ptpCount = myCases.filter((c) => c.crmStatus === 'PTP').length;
  const closedCount = myCases.filter((c) => c.crmStatus === 'Closed' || c.crmStatus === 'Paid').length;

  const initials = user?.name
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() ?? '?';

  return (
    <View style={s.root}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={s.scroll}>
        <View style={s.header}>
          <View style={s.avatar}>
            <Text style={s.avatarText}>{initials}</Text>
          </View>
          <Text style={s.name}>{user?.name ?? '—'}</Text>
          <Text style={s.role}>{user?.role ?? 'Field Officer'}</Text>
        </View>

        <View style={s.card}>
          <Text style={s.cardTitle}>Profile Details</Text>
          <InfoRow label="Email" value={user?.email ?? '—'} />
          <InfoRow label="Agent Code" value={user?.agentCode ?? '—'} />
          <InfoRow label="Role" value={user?.role ?? '—'} />
        </View>

        <View style={s.card}>
          <Text style={s.cardTitle}>My Statistics</Text>
          <View style={s.statsGrid}>
            <View style={s.statBox}>
              <Text style={s.statNum}>{myCases.length}</Text>
              <Text style={s.statLbl}>Assigned</Text>
            </View>
            <View style={s.statBox}>
              <Text style={[s.statNum, { color: '#f59e0b' }]}>{ptpCount}</Text>
              <Text style={s.statLbl}>Active PTP</Text>
            </View>
            <View style={s.statBox}>
              <Text style={[s.statNum, { color: '#10b981' }]}>{closedCount}</Text>
              <Text style={s.statLbl}>Closed</Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={s.logoutBtn}
          onPress={handleLogout}
          activeOpacity={0.8}
        >
          <Text style={s.logoutText}>Sign Out</Text>
        </TouchableOpacity>

        <Text style={s.version}>RecoVantage CRM v1.0</Text>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0f172a' },
  scroll: { paddingBottom: 40 },
  header: {
    alignItems: 'center',
    paddingTop: 64,
    paddingBottom: 32,
    backgroundColor: '#0f172a',
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#3b82f6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    shadowColor: '#3b82f6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 8,
  },
  avatarText: { fontSize: 28, fontWeight: '800', color: '#fff' },
  name: { fontSize: 22, fontWeight: '800', color: '#f8fafc', marginBottom: 4 },
  role: {
    fontSize: 12,
    color: '#64748b',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  card: {
    backgroundColor: '#1e293b',
    borderRadius: 16,
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#334155',
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#94a3b8',
    marginBottom: 14,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#0f172a',
  },
  infoLabel: { fontSize: 13, color: '#64748b' },
  infoValue: { fontSize: 13, color: '#f1f5f9', fontWeight: '600', maxWidth: '60%', textAlign: 'right' },
  statsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingTop: 8,
  },
  statBox: { alignItems: 'center' },
  statNum: { fontSize: 28, fontWeight: '800', color: '#3b82f6' },
  statLbl: { fontSize: 11, color: '#64748b', marginTop: 4 },
  logoutBtn: {
    backgroundColor: '#ef4444',
    marginHorizontal: 16,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#ef4444',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  logoutText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  version: { textAlign: 'center', color: '#334155', fontSize: 12 },
});
