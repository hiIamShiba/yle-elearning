import Link from "next/link";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireRole } from "@/lib/auth/require-role";
import { readUploadCatalog } from "@/lib/media/register";
import { AttachForm } from "./attach-form";
import { UploadForm } from "./upload-form";

/**
 * Teacher/admin route for audio: upload a recording, then file it against an exercise item.
 *
 * The role gate is the point of the route existing, in the same spirit as `/teacher`: a signed-out
 * visitor is redirected to the login page and a signed-in user without the role to `/forbidden`. The
 * page calls `requireRole` before `readUploadCatalog`, so a student cannot make the page query drafts
 * even by reaching it directly -- the redirect happens first, and the Server Action behind the form
 * checks the same role again on every call, so the browser being able to render this file at all is
 * not what authorizes the upload.
 *
 * Both forms are Client Components and both call Server Actions and nothing else. No credential,
 * service client or bucket name crosses into the browser here: the browser receives a presigned URL
 * from `requestUploadUrl` and PUTs the file straight to the bucket, which is why this page has no
 * route of its own for the bytes (spec §3, §10).
 */
export default async function TeacherAudioPage() {
  const profile = await requireRole("teacher", "admin");

  const catalog = await readUploadCatalog(profile);

  return (
    <div className="flex flex-1 flex-col items-center px-6 py-16">
      <div className="w-full max-w-2xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={1}>
              Audio
            </CardTitle>
            <CardDescription>
              Upload a recording against an exercise, then attach it to one of that exercise&apos;s
              items. Drafts are listed: audio is normally prepared before an exercise is published.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {catalog.exercises.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                There are no exercises yet, so there is nothing to upload audio against. A recording
                belongs to an exercise, so create one first.
              </p>
            ) : (
              <UploadForm catalog={catalog} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Attach a recording
            </CardTitle>
            <CardDescription>
              Point one of your recordings at an exercise item. Paste the media asset id shown after
              an upload. Leave the bounds blank to use the whole recording.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {catalog.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                There are no exercise items yet, so there is nothing to attach audio to.
              </p>
            ) : (
              <AttachForm catalog={catalog} />
            )}
          </CardContent>
        </Card>

        <p className="text-sm">
          <Link href="/teacher" className="underline">
            Back to teacher area
          </Link>
        </p>
      </div>
    </div>
  );
}
