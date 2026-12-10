<script lang="ts" setup>
import { fromHex, toBech32 } from '@cosmjs/encoding';
import { decodeAddress } from '@/libs/address';

let x = toBech32('neutronvaloper1', fromHex('3363E8F97B02ECC00289E72173D827543047ACDA'));
let add = decodeAddress('cosmosvaloper1jxv0u20scum4trha72c7ltfgfqef6nsch7q6cu');
let op = toBech32('neutronvaloper1', add.data);
console.log(x);
console.log(op);
</script>
<template>
  <div>address:</div>
</template>
