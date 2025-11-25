// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

contract RollupCore {
    address public immutable sequencer;

    bytes32 public stateRoot;

    uint256 public nextBatchId;

    event BatchPosted(
        uint256 indexed batchId,
        bytes32 indexed newStateRoot,
        address indexed poster,
        uint256 dataLength
    );

    constructor(address _sequencer, bytes32 _initialStateRoot) {
        sequencer = _sequencer;
        stateRoot = _initialStateRoot;
        nextBatchId = 1;
    }


    function postBatch(bytes32 _newStateRoot, bytes calldata _batchData) external {
        require(msg.sender == sequencer, "RollupCore: Caller is not the Sequencer");
        
        require(_newStateRoot != stateRoot, "RollupCore: State root must change");

        stateRoot = _newStateRoot;

        emit BatchPosted(
            nextBatchId,
            _newStateRoot,
            msg.sender,
            _batchData.length
        );

        nextBatchId++;

    }

}