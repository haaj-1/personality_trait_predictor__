import type { Metadata } from "next";
import { ResultsView } from "./ResultsView";

export const metadata: Metadata = {
  title: "Your results",
  description: "Big Five percentiles with margins of error, computed in the browser from answers carried in the link.",
  robots: { index: false },
};

export default function ResultsPage() {
  return <ResultsView />;
}
