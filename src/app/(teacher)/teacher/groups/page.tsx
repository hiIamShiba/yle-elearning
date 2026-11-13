import Link from "next/link";
import { GroupForm } from "@/features/classroom/forms";
import { teacherGroups } from "@/features/classroom/queries";

export default async function GroupsPage() {
  const groups = await teacherGroups();
  return <div className="space-y-8"><header><Link href="/teacher" className="text-sm text-primary underline">Teacher area</Link><h1 className="mt-3 text-3xl font-semibold">Class groups</h1><p className="mt-2 text-muted-foreground">Create a group, add provisioned students, and assign a lesson.</p></header><section className="rounded-xl border bg-card p-6"><h2 className="mb-4 text-xl font-semibold">Create a group</h2><GroupForm /></section><section><h2 className="mb-4 text-xl font-semibold">Your groups</h2>{groups.length ? <ul className="divide-y rounded-xl border bg-card">{groups.map(group => <li key={group.id} className="p-5"><Link className="font-medium text-primary underline" href={`/teacher/groups/${group.id}`}>{group.name}</Link></li>)}</ul> : <p className="text-muted-foreground">No groups yet.</p>}</section></div>;
}
