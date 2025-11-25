// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

interface IERC20 {
    function transferFrom(address sender, address recipient, uint256 amount) external returns (bool);
}

contract DepositBridge {
    IERC20 public immutable l1Token; 

    address public immutable rollupCore; 

    event Deposit(
        address indexed l1Sender,
        address indexed l2Recipient,
        uint256 amount,
        bytes data 
    );

    constructor(address _l1TokenAddress, address _rollupCoreAddress) {
        l1Token = IERC20(_l1TokenAddress);
        rollupCore = _rollupCoreAddress;
    }


    function deposit(address _l2Recipient, uint256 _amount) external {
        bool success = l1Token.transferFrom(msg.sender, address(this), _amount);
        require(success, "DepositBridge: Transfer failed");

        emit Deposit(
            msg.sender,
            _l2Recipient,
            _amount,
            "" 
        );
    }
}