import type { Metadata } from "next";
import { DemoNotice } from "../notice-page";

export const metadata: Metadata = { title: "Demo" };

export default function TooManyDemosPage() {
  return <DemoNotice title="Too many new demos right now">Try again in an hour. A demo you already opened still works.</DemoNotice>;
}
