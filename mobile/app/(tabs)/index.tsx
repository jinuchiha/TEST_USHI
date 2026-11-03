import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Case, casesApi, loginApi } from '../../src/api';
import { StatusColors } from '../../constants/colors';

interface StoredUser {
  id: string;
  name: string;
  email: string;
  role: string;
  agentCode: string;
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatAED(amount: number): string {
  return `AED ${amount.toLocaleString('en-AE', { maximumFractionDigits: 0 })}`;
}

interface StatCardProps {
  label: string;
  value: string | number;
  accent?: string;
}

function StatCard({ label, value, accent = '#3b82f6' }: StatCardProps) {
  return (
    <View style={[s.statCard, { borderTopColor: accent }]}>
      <Text style={s.statValue}>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

interface CaseRowProps {
  item: Case;
}

function CaseRow({ item }: CaseRowProps) {
  const statusColor = StatusColors[item.crmStatus] ?? '#64748b';
  return (
    <TouchableOpacity
      style={s.caseRow}
      onPress={() => router.push(`/case/${item.id}`)}
      activeOpacity={0.75}
    >
      <View style={s.caseRowLeft}>
        <Text style={s.caseName} numberOfLines={1}>{item.debtor.name}</Text>
        <Text style={s.caseSub} numberOfLines={1}>
          {item.loan.bank} · {item.loan.accountNumber}
        </Text>
      </View>
      <View>
        <View style={[s.badge, { backgroundColor: statusColor + '22' }]}>
          <Text style={[s.badgeText, { color: statusColor }]}>{item.crmStatus}</Text>
        </View>
        <Text style={s.caseBalance}>{formatAED(item.loan.currentBalance)}</Text>
      </View>
    </TouchableOpacity>
  );
}

export default function DashboardScreen() {
  const [user, setUser] = useState<StoredUser | null>(null);
  const [cases, setCases] = useState<Case[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [contactsToday] = useState(0);

  const load = useCallback(async () => {
    try {
      const [u, res] = await Promise.all([
        loginApi.getStoredUser(),
        casesApi.list(1, 200),
      ]);
      setUser(u);
      setCases(res.data ?? []);
    } catch {
      // silently keep stale data
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const myId = user?.id ?? '';
  const myCases = cases.filter((c) => c.officer?.id === myId || !myId);
  const totalCases = cases.length;
  const activePTP = cases.filter((c) => c.crmStatus === 'PTP').length;
  const recentCases = [...myCases]
    .sort((a, b) => new Date(b.creationDate).getTime() - new Date(a.creationDate).getTime())
    .slice(0, 5);

  return (
    <View style={s.root}>
      <StatusBar style="light" />
      <FlatList
        data={recentCases}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#3b82f6"
            colors={['#3b82f6']}
          />
        }
        ListHeaderComponent={
          <View>
            <View style={s.header}>
              <Text style={s.greeting}>{getGreeting()},</Text>
              <Text style={s.userName}>{user?.name ?? 'Officer'}</Text>
              <Text style={s.agentCode}>
                Agent Code: {user?.agentCode ?? '—'}
              </Text>
            </View>

            <View style={s.statsRow}>
              <StatCard label="Total Cases" value={totalCases} accent="#3b82f6" />
              <StatCard label="Active PTP" value={activePTP} accent="#f59e0b" />
              <StatCard label="Contacts Today" value={contactsToday} accent="#10b981" />
            </View>

            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>Recent Cases</Text>
              <TouchableOpacity onPress={() => router.push('/(tabs)/cases')}>
                <Text style={s.seeAll}>See All</Text>
              </TouchableOpacity>
            </View>
          </View>
        }
        renderItem={({ item }) => <CaseRow item={item} />}
        ItemSeparatorComponent={() => <View style={s.separator} />}
        ListEmptyComponent={
          <View style={s.empty}>
            <Text style={s.emptyText}>No cases assigned yet.</Text>
          </View>
        }
        contentContainerStyle={s.listContent}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0f172a' },
  header: {
    paddingHorizontal: 16,
    paddingTop: 60,
    paddingBottom: 24,
    backgroundColor: '#0f172a',
  },
  greeting: { fontSize: 14, color: '#94a3b8', fontWeight: '500' },
  userName: {
    fontSize: 26,
    fontWeight: '800',
    color: '#f8fafc',
    marginTop: 2,
  },
  agentCode: { fontSize: 12, color: '#475569', marginTop: 4 },
  statsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 24,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#1e293b',
    borderRadius: 14,
    padding: 14,
    borderTopWidth: 3,
    borderTopColor: '#3b82f6',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 4,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#f8fafc',
    marginBottom: 4,
  },
  statLabel: { fontSize: 11, color: '#64748b', fontWeight: '500' },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#f8fafc' },
  seeAll: { fontSize: 13, color: '#3b82f6', fontWeight: '600' },
  listContent: { paddingBottom: 24 },
  caseRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#1e293b',
    marginHorizontal: 16,
    borderRadius: 14,
  },
  caseRowLeft: { flex: 1, marginRight: 12 },
  caseName: { fontSize: 14, fontWeight: '600', color: '#f1f5f9' },
  caseSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  badge: {
    alignSelf: 'flex-end',
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 4,
  },
  badgeText: { fontSize: 11, fontWeight: '700' },
  caseBalance: { fontSize: 12, color: '#94a3b8', textAlign: 'right' },
  separator: { height: 8 },
  empty: { padding: 40, alignItems: 'center' },
  emptyText: { color: '#475569', fontSize: 14 },
});
