import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Case, casesApi } from '../../src/api';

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

function getStatusColor(status: string): string {
  return STATUS_COLORS[status] ?? '#64748b';
}

function formatAED(amount: number): string {
  return `AED ${amount.toLocaleString('en-AE', { maximumFractionDigits: 0 })}`;
}

interface CaseItemProps {
  item: Case;
}

const CaseItem = React.memo(function CaseItem({ item }: CaseItemProps) {
  const color = getStatusColor(item.crmStatus);

  const handlePress = useCallback(() => {
    router.push(`/case/${item.id}`);
  }, [item.id]);

  return (
    <TouchableOpacity style={s.card} onPress={handlePress} activeOpacity={0.75}>
      <View style={s.cardTop}>
        <View style={s.cardLeft}>
          <Text style={s.debtorName} numberOfLines={1}>
            {item.debtor.name}
          </Text>
          <Text style={s.accountNum} numberOfLines={1}>
            {item.loan.accountNumber}
          </Text>
        </View>
        <View style={[s.badge, { backgroundColor: color + '22' }]}>
          <Text style={[s.badgeText, { color }]}>{item.crmStatus}</Text>
        </View>
      </View>
      <View style={s.cardBottom}>
        <Text style={s.bankText}>{item.loan.bank}</Text>
        <Text style={s.balanceText}>{formatAED(item.loan.currentBalance)}</Text>
      </View>
      <View style={s.cardFooter}>
        <Text style={s.officerText}>
          Officer: {item.officer?.name ?? '—'}
        </Text>
        <Text style={s.productText}>{item.loan.product}</Text>
      </View>
    </TouchableOpacity>
  );
});

export default function CasesScreen() {
  const [cases, setCases] = useState<Case[]>([]);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await casesApi.list(1, 200);
      setCases(res.data ?? []);
    } catch {
      // keep stale data on error
    } finally {
      setLoading(false);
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

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return cases;
    return cases.filter(
      (c) =>
        c.debtor.name.toLowerCase().includes(q) ||
        c.loan.accountNumber.toLowerCase().includes(q) ||
        c.crmStatus.toLowerCase().includes(q)
    );
  }, [cases, search]);

  return (
    <View style={s.root}>
      <StatusBar style="light" />
      <View style={s.header}>
        <Text style={s.title}>Cases</Text>
        <Text style={s.count}>{filtered.length} of {cases.length}</Text>
      </View>

      <View style={s.searchWrap}>
        <TextInput
          style={s.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search by name or account..."
          placeholderTextColor="#475569"
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
      </View>

      {loading ? (
        <View style={s.loadingWrap}>
          <Text style={s.loadingText}>Loading cases...</Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <CaseItem item={item} />}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#3b82f6"
              colors={['#3b82f6']}
            />
          }
          ItemSeparatorComponent={() => <View style={s.sep} />}
          ListEmptyComponent={
            <View style={s.empty}>
              <Text style={s.emptyText}>
                {search ? 'No results for your search.' : 'No cases found.'}
              </Text>
            </View>
          }
          contentContainerStyle={s.listContent}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0f172a' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: 16,
    paddingTop: 60,
    paddingBottom: 12,
  },
  title: { fontSize: 26, fontWeight: '800', color: '#f8fafc' },
  count: { fontSize: 13, color: '#475569', marginBottom: 4 },
  searchWrap: { paddingHorizontal: 16, marginBottom: 12 },
  searchInput: {
    backgroundColor: '#1e293b',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: '#f8fafc',
  },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadingText: { color: '#475569', fontSize: 14 },
  listContent: { paddingHorizontal: 16, paddingBottom: 24 },
  card: {
    backgroundColor: '#1e293b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#334155',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 3,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  cardLeft: { flex: 1, marginRight: 8 },
  debtorName: { fontSize: 15, fontWeight: '700', color: '#f1f5f9' },
  accountNum: { fontSize: 12, color: '#64748b', marginTop: 2 },
  badge: {
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { fontSize: 11, fontWeight: '700' },
  cardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  bankText: { fontSize: 13, color: '#94a3b8' },
  balanceText: { fontSize: 13, fontWeight: '600', color: '#f8fafc' },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#0f172a',
  },
  officerText: { fontSize: 11, color: '#475569' },
  productText: { fontSize: 11, color: '#475569' },
  sep: { height: 8 },
  empty: { padding: 40, alignItems: 'center' },
  emptyText: { color: '#475569', fontSize: 14 },
});
