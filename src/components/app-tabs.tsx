import { Tabs } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function AppTabs() {
  const insets = useSafeAreaInsets();

  // Ruang aman bawah otomatis mengikuti gesture bar / tombol navigasi HP
  const safeBottom = Math.max(insets.bottom, Platform.OS === 'android' ? 14 : 10);
  const tabHeight = 56 + safeBottom;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#15803d',     // Hijau daun tua yang tegas & jelas
        tabBarInactiveTintColor: '#64748b',   // Abu-abu slate lembut
        tabBarHideOnKeyboard: true,           // Otomatis sembunyikan jika keyboard aktif
        tabBarStyle: {
          backgroundColor: '#f0fdf4',         // Latar hijau pastel lembut (Mint/Sage)
          borderTopWidth: 1,
          borderTopColor: '#dcfce7',          // Garis pemisah hijau mint tipis
          height: tabHeight,
          paddingBottom: safeBottom,
          paddingTop: 6,
          elevation: 6,
          shadowColor: '#000',
          shadowOpacity: 0.06,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: -2 },
        },
        tabBarItemStyle: {
          height: 50,
          justifyContent: 'center',
          alignItems: 'center',
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '700',
          marginTop: 2,
        },
        // Responsivitas sentuhan instan dengan efek sentuh (Ripple / Opacity)
        tabBarButton: ({ ref, ...props }) => (
          <Pressable
            {...props}
            android_ripple={{
              color: 'rgba(21, 128, 61, 0.15)',
              borderless: true,
              radius: 40,
            }}
            style={({ pressed }) => [
              props.style as any,
              {
                opacity: pressed ? 0.7 : 1,
                justifyContent: 'center',
                alignItems: 'center',
              },
            ]}
          />
        ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Kasir',
          tabBarIcon: ({ focused }) => (
            <View style={[styles.tabIconBox, focused && styles.tabIconBoxActive]}>
              <Text style={{ fontSize: focused ? 20 : 18 }}>🛒</Text>
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="explore"
        options={{
          title: 'Inventaris',
          tabBarIcon: ({ focused }) => (
            <View style={[styles.tabIconBox, focused && styles.tabIconBoxActive]}>
              <Text style={{ fontSize: focused ? 20 : 18 }}>📦</Text>
            </View>
          ),
        }}
      />

      <Tabs.Screen
        name="history"
        options={{
          title: 'Riwayat',
          tabBarIcon: ({ focused }) => (
            <View style={[styles.tabIconBox, focused && styles.tabIconBoxActive]}>
              <Text style={{ fontSize: focused ? 20 : 18 }}>📊</Text>
            </View>
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabIconBox: {
    width: 46,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIconBoxActive: {
    backgroundColor: '#dcfce7', // Kapsul hijau mint pastel saat tab aktif
  },
});
