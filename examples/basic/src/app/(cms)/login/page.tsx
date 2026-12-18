import { cms } from "@/cms";
import { cmsAction } from "@/app/cms-action";

export default function LoginPage(props: PageProps<"/login">) {
  return <cms.Login searchParams={props.searchParams} action={cmsAction} />;
}
