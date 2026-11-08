import { CourseList, PageHeading } from "@/features/learning/components";
import { loadLearning } from "@/features/learning/loader";

export default async function LearnPage() {
  const data = await loadLearning();
  return <><PageHeading eyebrow="Build your English" title="Courses"><p>Choose a course, explore a skill, and find your next practice session.</p></PageHeading><CourseList data={data} /></>;
}
