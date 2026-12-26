import type { Metadata } from "next";
import { DemoNotice } from "../notice-page";

export const metadata: Metadata = { title: "Demo" };

export default function DemoFailedPage() {
  return <DemoNotice title="The demo could not start">Something went wrong on our side. Please try again.</DemoNotice>;
}
