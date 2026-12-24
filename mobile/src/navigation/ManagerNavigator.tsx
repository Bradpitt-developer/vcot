import React, { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useFocusEffect } from "@react-navigation/native";
import {
  ClipboardPenLine,
  History,
  Truck,
  UserRound,
} from "lucide-react-native";

import { colors } from "../constants/theme";
import { data } from "../services/data";
import { ManagerAccountScreen } from "../screens/manager/ManagerAccountScreen";
import { ManagerHistoryScreen } from "../screens/manager/ManagerHistoryScreen";
import { ManagerHomeScreen } from "../screens/manager/ManagerHomeScreen";
import { ManagerTransportScreen } from "../screens/manager/ManagerTransportScreen";
import type { ManagerTabParamList } from "./types";

const Tab = createBottomTabNavigator<ManagerTabParamList>();

export function ManagerNavigator() {
  const [transportAllowed, setTransportAllowed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void data
        .managerHome()
        .then((home) => {
          if (!active) return;
          setTransportAllowed(
            home.assignments.some(
              (assignment) => assignment.workStep.trim().toLowerCase() === "transport"
            )
          );
        })
        .catch(() => {
          if (active) setTransportAllowed(false);
        });
      return () => {
        active = false;
      };
    }, [])
  );

  return (
    <Tab.Navigator
      initialRouteName="Entry"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.tabLabel,
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tab.Screen
        name="Entry"
        component={ManagerHomeScreen}
        options={{
          title: "Add work",
          tabBarIcon: ({ color }) => (
            <ClipboardPenLine size={21} color={color} strokeWidth={2.2} />
          ),
        }}
      />
      <Tab.Screen
        name="Transport"
        component={ManagerTransportScreen}
        options={{
          title: "Transport",
          tabBarIcon: ({ color }) => (
            <Truck
              size={21}
              color={transportAllowed ? color : colors.disabled}
              strokeWidth={2.2}
            />
          ),
          tabBarButton: transportAllowed
            ? undefined
            : (props) => (
                <View
                  style={[props.style, styles.disabledTab]}
                  pointerEvents="none"
                  accessibilityState={{ disabled: true }}
                >
                  {props.children}
                </View>
              ),
        }}
      />
      <Tab.Screen
        name="History"
        component={ManagerHistoryScreen}
        options={{
          title: "History",
          tabBarIcon: ({ color }) => (
            <History size={21} color={color} strokeWidth={2.2} />
          ),
        }}
      />
      <Tab.Screen
        name="Account"
        component={ManagerAccountScreen}
        options={{
          title: "Account",
          tabBarIcon: ({ color }) => (
            <UserRound size={21} color={color} strokeWidth={2.2} />
          ),
        }}
      />
    </Tab.Navigator>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.line,
    borderTopWidth: 1,
  },
  tabLabel: {
    fontSize: 10.5,
    fontWeight: "600",
  },
  disabledTab: {
    opacity: 0.45,
  },
});
