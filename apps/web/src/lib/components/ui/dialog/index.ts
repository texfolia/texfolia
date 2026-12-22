import { Dialog as Root } from "@ui-sdk/svelte/dialog";

import Backdrop from "./dialog-backdrop.svelte";
import Body from "./dialog-body.svelte";
import Close from "./dialog-close.svelte";
import Content from "./dialog-content.svelte";
import Description from "./dialog-description.svelte";
import Footer from "./dialog-footer.svelte";
import Header from "./dialog-header.svelte";
import Title from "./dialog-title.svelte";
import Trigger from "./dialog-trigger.svelte";

export {
  Backdrop,
  Body,
  Close,
  Close as DialogClose,
  Content,
  Content as DialogContent,
  Description,
  Footer,
  Header,
  Root,
  Root as Dialog,
  Title,
  Title as DialogTitle,
  Trigger,
  Trigger as DialogTrigger,
};
