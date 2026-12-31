/**
 * Runs in the page's own world, where its scripts call the clipboard. Tells page.ts what a "Copy"
 * button just copied, and changes nothing about how copying works.
 */
export {};

const mark = Symbol.for("ks:hooked");
const proto = Clipboard.prototype as Clipboard & { [mark]?: true };

if (!proto[mark]) {
  Object.defineProperty(proto, mark, { value: true });
  const tell = (text: string) => document.dispatchEvent(new CustomEvent("ks:copied", { detail: text }));
  proto.writeText = new Proxy(proto.writeText, {
    apply(copy, self, args) {
      tell(String(args[0]));
      return Reflect.apply(copy, self, args);
    },
  });
  proto.write = new Proxy(proto.write, {
    apply(copy, self, args) {
      for (const item of args[0] as ClipboardItem[]) {
        if (item.types?.includes("text/plain")) void item.getType("text/plain").then((b) => b.text()).then(tell, () => {});
      }
      return Reflect.apply(copy, self, args);
    },
  });
}
