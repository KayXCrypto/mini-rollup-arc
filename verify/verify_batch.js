//  verify_batch.js  
require('dotenv').config();
const { ethers, JsonRpcProvider, Contract, Interface } = require('ethers');
const { L2StateModel, decodeBatchData, processBatch } = require('../sequencer/processor');
const { argv } = require('process');


const ARC_RPC_URL = process.env.ARC_RPC_URL;
const ROLLUP_CORE_ADDRESS = process.env.ROLLUP_CORE_ADDRESS;

// ABI 
const ROLLUP_CORE_ABI = [
    "function postBatch(bytes32 _newStateRoot, bytes calldata _batchData) external",
    "event BatchPosted(uint256 indexed batchId, bytes32 indexed newStateRoot, address indexed poster, uint256 dataLength)"
];

if (!ROLLUP_CORE_ADDRESS) {
    console.error("Configuration error: ROLLUP_CORE_ADDRESS not found in .env file.");
    process.exit(1);
}

const provider = new JsonRpcProvider(ARC_RPC_URL);
const rollupCoreContract = new Contract(ROLLUP_CORE_ADDRESS, ROLLUP_CORE_ABI, provider);
const rollupCoreInterface = new Interface(ROLLUP_CORE_ABI);


async function getBatchDetailsFromL1(txHash) {
    console.log(`\n1. Fetching details for Transaction Hash: ${txHash}`);

    const tx = await provider.getTransaction(txHash);
    if (!tx || !tx.data) {
        throw new Error(`Transaction ${txHash} not found or has no data.`);
    }

    const receipt = await provider.getTransactionReceipt(txHash);
    if (!receipt || !receipt.logs || receipt.logs.length === 0) {
        throw new Error(`Receipt for ${txHash} not found or contains no logs.`);
    }

    const log = rollupCoreInterface.parseLog(receipt.logs[0]);
    if (!log || log.name !== 'BatchPosted') {
        throw new Error("Could not parse BatchPosted event from logs.");
    }

    const batchId = Number(log.args.batchId);
    const postedRoot = log.args.newStateRoot;

    const decodedCalldata = rollupCoreInterface.decodeFunctionData('postBatch', tx.data);
    const batchDataBytes = decodedCalldata[1];

    const batchData = ethers.hexlify(batchDataBytes);

    console.log(`    -> Batch ID: ${batchId}`);
    console.log(`    -> On-chain Posted Root: ${postedRoot}`);
    console.log(`    -> Data Length: ${ethers.getBytes(batchData).length} bytes`);

    return { batchId, postedRoot, batchData };
}


async function verifyBatchConsistency(txHash) {
    try {
        const { batchId, postedRoot, batchData } = await getBatchDetailsFromL1(txHash);

        console.log(`\n2. Reconstructing L2 State and Re-executing Transactions (Batch ID ${batchId})...`);

        const l2StateVerifier = new L2StateModel();

        const transactions = decodeBatchData(batchData);

        processBatch(l2StateVerifier, transactions);

        const reCalculatedRoot = l2StateVerifier.calculateStateRoot();

        console.log(`\n3. Verification Check:`);
        console.log(` - Root Recalculated (Verifier): ${reCalculatedRoot}`);
        console.log(` - Root Posted to L1 (Sequencer): ${postedRoot}`);


        if (reCalculatedRoot === postedRoot) {
            console.log(`\n✅ RESULT: BATCH ID ${batchId} IS VALID (L1/L2 Consistency OK).`);
            return true;
        } else {
            console.log(`\n❌ RESULT: BATCH ID ${batchId} IS ERRORS OR SHOWS SIGNS OF FRAUD!`);
            return false;
        }

    } catch (error) {
        console.error(`\n!!! ERROR DURING VERIFICATION: ${error.message}`);
        return false;
    }
}

const txHashToVerify = argv[2];

if (!txHashToVerify || !txHashToVerify.startsWith('0x') || txHashToVerify.length !== 66) {
    console.error(`\nError: Please provide a valid Tx Hash.`);
    console.log(`Usage: node verifier/verify_batch.js [TX_HASH]`);
    console.log(`Example: node verifier/verify_batch.js 0x...abcdef123`);
} else {
    verifyBatchConsistency(txHashToVerify);
}