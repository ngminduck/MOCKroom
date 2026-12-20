import type { Metadata } from "next";
import { UploadScreen } from "@/features/reading/components/upload/upload-screen";

export const metadata: Metadata = {
  title: "Practice Reading",
  description:
    "Upload a .doc, .docx or .pdf IELTS Reading test and start a timed computer-based practice session with highlighting, notes and automatic scoring.",
  alternates: { canonical: "/practice" },
  openGraph: {
    title: "Practice IELTS Reading | MOCK room",
    description:
      "Upload your own IELTS Reading test and practise in a timed computer-based exam interface.",
    url: "/practice",
  },
};

export default async function PracticePage({
  searchParams,
}: {
  searchParams: Promise<{ skill?: string | string[] }>;
}) {
  const params = await searchParams;
  const skill = Array.isArray(params.skill) ? params.skill[0] : params.skill;
  return <UploadScreen initialSkill={skill} />;
}
