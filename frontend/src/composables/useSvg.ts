import { h, defineComponent, type Component } from 'vue'

interface SvgPictogram {
  elem: string
  attrs: Record<string, string>
  content: any[]
}

/**
 * Creates an SVG component from an svg pictogram object from @carbon/pictograms
 * @param svg The pictogram from @carbon/pictograms
 * @returns A component that renders the SVG
 */
const useSvg = (svg: SvgPictogram): Component =>
  defineComponent(() => {
    const { elem, attrs, content } = svg
    return () =>
      h(
        elem,
        attrs,
        content.map((_content: any) => h(_content.elem, _content.attrs, _content.content)),
      )
  })

export default useSvg
