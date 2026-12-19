import {theme} from "../lib/theme";
import { useEffect } from "react";
import { enablePushRegistrationRetry } from "../lib/notifications";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import MandatoryUpdateGate from "../lib/MandatoryUpdateGate";

export default function RootLayout() {
  useEffect(()=>{enablePushRegistrationRetry()},[]);
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, animation: "fade", contentStyle: { backgroundColor: theme.background } }} />
      <MandatoryUpdateGate />
    </>
  );
}
