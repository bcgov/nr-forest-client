<template>
  <div>
    <div class="waiting">
      <bx-loading type="small"> </bx-loading>
    </div>
  </div>
</template>

<script setup lang="ts"></script>

<style scoped>
.waiting {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100vh;
}
.waiting bx-loading {
  height: 5.5rem;
}
</style>
