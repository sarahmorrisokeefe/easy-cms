import { cms } from "@/cms";
import { cmsAction } from "@/app/cms-action";

export default function ConsentPage(props: PageProps<"/consent">) {
  return <cms.Consent searchParams={props.searchParams} action={cmsAction} />;
}
