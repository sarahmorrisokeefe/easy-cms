import { cms } from "@/cms";
import { cmsAction } from "@/app/cms-action";

export default function AdminPage(props: PageProps<"/admin/[[...path]]">) {
  return <cms.Admin params={props.params} action={cmsAction} />;
}
