// sequencer.js 

import 'dotenv/config';
import {
    JsonRpcProvider,
    Wallet,
    Contract,
    getAddress,
    parseUnits,
    Interface
} from "ethers";

import { L2StateModel, encodeBatchData, processBatch } from './processor.js';

import { webcrypto as cryptoRandom } from 'node:crypto';


const ARC_RPC_URL = process.env.ARC_RPC_URL;
const ROLLUP_CORE_ADDRESS = process.env.ROLLUP_CORE_ADDRESS;
const SEQUENCER_PRIVATE_KEY = process.env.SEQUENCER_PRIVATE_KEY;
const NUM_TRANSFERS = 1000;


const DUMMY_ADDRESSES = Array.from({ length: 50 }, (_, i) =>
    getAddress(`0x${(i + 1).toString(16).padStart(40, '0')}`)
);

// ABI 

const ROLLUP_CORE_ABI = [
    "function stateRoot() view returns (bytes32)",
    "function postBatch(bytes32 _newStateRoot, bytes calldata _batchData) external",
    "event BatchPosted(uint256 indexed batchId, bytes32 indexed newStateRoot, address indexed poster, uint256 dataLength)"
];


const provider = new JsonRpcProvider(ARC_RPC_URL);
const wallet = new Wallet(SEQUENCER_PRIVATE_KEY, provider);

const rollupCoreContract = new Contract(ROLLUP_CORE_ADDRESS, ROLLUP_CORE_ABI, wallet);


function createMockTransactions(count) {
    const txs = [];
    const randomArray = new Uint32Array(1);

    for (let i = 0; i < count; i++) {
        cryptoRandom.getRandomValues(randomArray);
        const randomIndex = randomArray[0];


        const randomElement = (arr) => arr[Math.floor(randomIndex / (0xffffffff + 1) * arr.length)];

        const sender = randomElement(DUMMY_ADDRESSES);
        const receiver = randomElement(DUMMY_ADDRESSES);

        const amountValue = BigInt(Math.floor(randomIndex / (0xffffffff + 1) * 100000) + 100);

        txs.push({ sender, receiver, amount: amountValue });
    }
    return txs;
}



async function postBatchToArc(encodedData, newStateRoot) {
    console.log(`\n--- 2. Posting Batch to Arc L1 ---`);
    try {

        const gasEstimate = await rollupCoreContract.postBatch.estimateGas(
            newStateRoot,
            encodedData
        );


        const gasLimit = (gasEstimate * 120n) / 100n;

        const tx = await rollupCoreContract.postBatch(
            newStateRoot,
            encodedData,
            {
                gasLimit: gasLimit,
            }
        );

        console.log(`Transaction sent. Hash: ${tx.hash}`);
        const receipt = await tx.wait();

        return receipt;

    } catch (error) {
        console.error(`!!! ERROR posting batch. Chi tiết:`, error.message);
        throw error;
    }
}

async function main() {
    console.log(`Sequencer Address: ${wallet.address}`);


    const l2State = new L2StateModel();


    let currentRootL1 = await rollupCoreContract.stateRoot();
    console.log(`Current State Root (L1): ${currentRootL1}`);


    const beforeStateRoot = l2State.calculateStateRoot();


    const transactions = createMockTransactions(NUM_TRANSFERS);
    console.log(`\n--- 1. L2 Transactions ---`);
    console.log(`Created ${transactions.length} mock L2 transfers.`);


    const txResults = processBatch(l2State, transactions);


    const newStateRoot = l2State.calculateStateRoot();
    console.log(`\nCalculated New State Root: ${newStateRoot}`);


    const batchData = encodeBatchData(transactions);

    try {
        const receipt = await postBatchToArc(batchData, newStateRoot);

        console.log("\n*** BATCH POSTED SUCCESSFULLY ***");
        console.log(`Arc L1 Tx Hash: ${receipt.hash}`);
        console.log(`Gas Used: ${receipt.gasUsed.toString()}`);


        const iface = new Interface(ROLLUP_CORE_ABI);

        const log = receipt.logs.map(log => {
            try {
                return iface.parseLog(log);
            } catch (e) {
                return null;
            }
        }).find(parsed => parsed && parsed.name === 'BatchPosted');

        if (log) {
            console.log(`\n--- On-Chain Proof (Event Log) ---`);
            console.log(` Batch ID: ${log.args.batchId.toString()}`);
            console.log(` New State Root (Posted): ${log.args.newStateRoot}`);
            console.log(` Data Length: ${log.args.dataLength.toString()} bytes`);


            if (log.args.newStateRoot === newStateRoot) {
                console.log(`\n✅ L2/L1 Root Matching: Posted Root (on-chain) MATCHES the calculated Root (off-chain).`);
            } else {
                console.log(`\n❌ COLLECT ERROR: Posted Root DOES NOT MATCH Calculated Root!`);
            }
        }

    } catch (e) {
        console.error(`\n!!! Program stopped due to batch error.`, e);
    }
}

main().catch(error => {
    console.error(`Common errors during running:`, error);
    process.exit(1);
});