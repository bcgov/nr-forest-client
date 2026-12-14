<script setup lang="ts">
import { ref, watch, nextTick } from "vue";
// Carbon
import '@carbon/web-components/es/components/text-input/index';
import type { CDSTextInput } from "@carbon/web-components";
// Types
import { DatePart } from "./common";
import { fieldKey } from "@/helpers/testKeys";

// Define the input properties for this component
const props = defineProps<{
  parentId: string;
  parentTitle: string;
  datePart: DatePart;
  selectedValue: string;
  enabled?: boolean;
  invalid: boolean;
  warning: boolean;
  required?: boolean;
  autocomplete?: string;
}>();

const emit = defineEmits<{
  blur: [event: FocusEvent]
  input: [event: Event]
}>();

const datePartName = DatePart[props.datePart];

const capitalizedDatePart = datePartName[0].toUpperCase() + datePartName.substring(1);

const id = props.parentId + capitalizedDatePart;

defineExpose({
  id,
});

const placeholders = {
  [DatePart.year]: "YYYY",
  [DatePart.month]: "MM",
  [DatePart.day]: "DD",
};

const placeholder = placeholders[props.datePart];

const mask = "#".repeat(placeholder.length);

/*
The accessible name is intentionally the composite "<parentTitle> <datePartName>"
("Date of birth year"), not the bare part name. A screen reader announcing "year"
alone inside a form that holds several dates gives no context, so this must stay.

Consequence for tests: the composite differs from the visible shadow <label>
("Year", `:label="capitalizedDatePart"` below), so a test cannot resolve this host
by assuming `aria-label` equals the label it sees. Do not "fix" that by aligning
the two. This host carries the same stable key as every other form component,
`data-test="field-<id>"` from fieldKey(), where `id` is
`parentId + capitalizedDatePart` -- e.g. "field-birthdateYear" -- so a test can
address the Year/Month/Day parts without touching aria.
*/
const ariaLabel = `${props.parentTitle} ${datePartName}`;

const cdsTextInputRef = ref<InstanceType<typeof CDSTextInput> | null>(null);

watch(cdsTextInputRef, async (cdsTextInput) => {
  if (cdsTextInput) {
    // wait for the DOM updates to complete
    await nextTick();

    const input = cdsTextInput.shadowRoot?.querySelector("input");
    if (input) {
      // display numeric keyboard on mobile devices
      input.inputMode = "numeric";
    }
  }
});
</script>

<template>
  <div class="input-group">
    <cds-text-input
      v-if="enabled"
      :class="warning ? 'warning' : ''"
      ref="cdsTextInputRef"
      :id="id"
      :autocomplete="autocomplete"
      :required="required"
      :label="capitalizedDatePart"
      :aria-label="ariaLabel"
      :placeholder="placeholder"
      :value="selectedValue"
      :disabled="!enabled"
      :invalid="invalid"
      :warn="warning"
      @blur="(e) => emit('blur', e)"
      @input="(e) => emit('input', e)"
      :data-focus="id"
      :data-scroll="id"
      :data-id="'input-' + parentId + '-' + datePartName"
      :data-test="fieldKey(id)"
      v-shadow="4"
      v-masked="mask"
    />
  </div>
</template>
