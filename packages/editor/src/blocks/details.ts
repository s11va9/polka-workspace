import { DetailsBlock } from "@polka/document-model";

// Pinned Details 3.31.4 drops other attrs when toggling open. Preserve schema-2 block identity.
export const StableDetails = DetailsBlock.extend({
  addNodeView() {
    const render = this.parent?.();
    if (!render) return null;
    return (props) => {
      const view = render(props);
      const toggle =
        view.dom instanceof HTMLElement ? view.dom.querySelector<HTMLButtonElement>(":scope > button") : null;
      const clicked = (event: MouseEvent) => {
        if (!this.options.persist || !props.editor.isEditable || typeof props.getPos !== "function") return;
        event.stopImmediatePropagation();
        const { from, to } = props.editor.state.selection;
        props.editor
          .chain()
          .command(({ tr }) => {
            const pos = props.getPos();
            if (typeof pos !== "number") return false;
            const current = tr.doc.nodeAt(pos);
            if (current?.type.name !== "details") return false;
            tr.setNodeMarkup(pos, undefined, { ...current.attrs, open: !current.attrs.open });
            return true;
          })
          .setTextSelection({ from, to })
          .focus(undefined, { scrollIntoView: false })
          .run();
      };
      toggle?.addEventListener("click", clicked, true);
      const syncIdentity = (node: typeof props.node) => {
        if (!(view.dom instanceof HTMLElement)) return;
        if (node.attrs.blockId) view.dom.setAttribute("data-block-id", node.attrs.blockId);
        else view.dom.removeAttribute("data-block-id");
      };
      syncIdentity(props.node);
      return {
        ...view,
        update: (node, decorations, innerDecorations) => {
          const updated = view.update?.(node, decorations, innerDecorations) ?? false;
          if (updated) syncIdentity(node);
          return updated;
        },
        destroy: () => {
          toggle?.removeEventListener("click", clicked, true);
          view.destroy?.();
        },
      };
    };
  },
});
