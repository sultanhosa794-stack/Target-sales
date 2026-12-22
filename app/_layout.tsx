import {startSmartAttendance} from "../lib/smartAttendance";
import {startSalesSync} from "../lib/salesSync";
import {theme} from "../lib/theme";
import { useEffect } from "react";
import { startAppVersionReporting } from "../lib/appVersion";
import { enablePushRegistrationRetry } from "../lib/notifications";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import MandatoryUpdateGate from "../lib/MandatoryUpdateGate";

export default function RootLayout() {
  useEffect(()=>{enablePushRegistrationRetry()},[]);
  useEffect(()=>startAppVersionReporting(),[]);
  useEffect(()=>startSmartAttendance(),[]);
  useEffect(()=>startSalesSync(),[]);
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, animation: "fade", contentStyle: { backgroundColor: theme.background } }} />
      <MandatoryUpdateGate />
    </>
  );
}
