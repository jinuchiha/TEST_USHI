import { Tabs } from 'expo-router';
import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

interface TabIconProps {
  focused: boolean;
  label: string;
  symbol: string;
}

function TabIcon({ focused, label, symbol }: TabIconProps) {
  return (
    <View style={ti.wrap}>
      <Text style={[ti.symbol, focused && ti.symbolActive]}>{symbol}</Text>
      <Text style={[ti.label, focused && ti.labelActive]}>{label}</Text>
    </View>
  );
}

const ti = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 4 },
  symbol: { fontSize: 20, color: '#475569' },
  symbolActive: { color: '#3b82f6' },
  label: { fontSize: 10, color: '#475569', marginTop: 2 },
  labelActive: { color: '#3b82f6', fontWeight: '600' },
});

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: '#0f172a',
          borderTopColor: '#1e293b',
          borderTopWidth: 1,
          height: Platform.OS === 'ios' ? 84 : 64,
          paddingBottom: Platform.OS === 'ios' ? 24 : 8,
        },
        tabBarShowLabel: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          tabBarIcon: ({ focused }) => (
            <TabIcon focused={focused} label="Dashboard" symbol="◎" />
          ),
        }}
      />
      <Tabs.Screen
        name="cases"
        options={{
          tabBarIcon: ({ focused }) => (
            <TabIcon focused={focused} label="Cases" symbol="≡" />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          tabBarIcon: ({ focused }) => (
            <TabIcon focused={focused} label="Profile" symbol="⊙" />
          ),
        }}
      />
    </Tabs>
  );
}
