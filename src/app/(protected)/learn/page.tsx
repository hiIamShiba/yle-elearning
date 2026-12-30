import { CourseList, PageHeading } from "@/features/learning/components";
import { loadCourseOverview } from "@/features/learning/loader";
import { Icon } from "@/components/ui/icon";

export default async function LearnPage() {
  const data = await loadCourseOverview();
  return <><PageHeading title="Courses"><p>Choose a course, explore a skill, and find your next practice session.</p></PageHeading><div className="mb-7 flex flex-wrap items-center justify-between gap-3 border-y py-4"><div className="flex items-center gap-3 text-sm font-medium"><Icon name="library" className="size-5 text-primary" />Your course library</div><p className="text-xs text-muted-foreground">{data.courses.length} {data.courses.length === 1 ? "course" : "courses"} available</p></div><CourseList data={data} /></>;
}
