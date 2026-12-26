import type { Metadata } from "next";
import { DemoNotice } from "../notice-page";

export const metadata: Metadata = { title: "Demo" };

export default function NoMoreDemosPage() {
  return <DemoNotice title="Today’s demos are all taken">New demos open again tomorrow. A demo you already opened still works.</DemoNotice>;
}
