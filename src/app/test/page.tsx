import type { Metadata } from "next";
import { TestRunner } from "./TestRunner";

export const metadata: Metadata = {
  title: "Take the test",
  description: "One statement at a time. Answer 20, 30 or all 50 and see your Big Five percentiles with their margins of error.",
  // Rendered in the browser from the link (the prerendered page is an empty shell), so keep it out of search.
  robots: { index: false },
};

export default function TestPage() {
  return <TestRunner />;
}
