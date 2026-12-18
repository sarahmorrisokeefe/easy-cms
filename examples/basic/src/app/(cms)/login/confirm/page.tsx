import { cms } from "@/cms";
import { cmsAction } from "@/app/cms-action";

export default function ConfirmPage(props: PageProps<"/login/confirm">) {
  return <cms.Confirm searchParams={props.searchParams} action={cmsAction} />;
}
