import { AttemptList, PageHeading } from "@/features/learning/components";
import { loadLearning } from "@/features/learning/loader";

export default async function HistoryPage() {
  const data = await loadLearning();
  return <><PageHeading eyebrow="Keep moving forward" title="Attempt history"><p>Every practice session, saved in one place. Review a result or give an exercise another try.</p></PageHeading><AttemptList attempts={data.attempts} exercises={data.exercises} historicalExerciseMeta={data.historicalExerciseMeta} /></>;
}
