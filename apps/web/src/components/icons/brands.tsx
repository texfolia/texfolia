import github from "~/assets/brands/github.svg?raw";
import gitlab from "~/assets/brands/gitlab.svg?raw";
import google from "~/assets/brands/google.svg?raw";
import microsoft from "~/assets/brands/microsoft.svg?raw";

import styles from "./brands.module.css";

type BrandIconProps = {
  class?: string;
  "data-show"?: string;
};

function BrandIcon(props: BrandIconProps & { svg: string }) {
  return (
    <span
      aria-hidden="true"
      class={[styles.icon, props.class]}
      data-show={props["data-show"]}
      innerHTML={props.svg}
    />
  );
}

export const GitHubIcon = (props: BrandIconProps) => (
  <BrandIcon {...props} svg={github} />
);
export const GitLabIcon = (props: BrandIconProps) => (
  <BrandIcon {...props} svg={gitlab} />
);
export const GoogleIcon = (props: BrandIconProps) => (
  <BrandIcon {...props} svg={google} />
);
export const MicrosoftIcon = (props: BrandIconProps) => (
  <BrandIcon {...props} svg={microsoft} />
);
